import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { createFixtures } from '../helpers/fixtures'

const projectRoot = resolve(__dirname, '..', '..')

let dataDir: string
let app: ElectronApplication
let page: Page
const runtimeErrors: string[] = []

async function wheelZoom(steps: number): Promise<void> {
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, steps)
  await page.keyboard.up('Control')
}

type AnchorPoint = { index: number; u: number; v: number }

// Imagen (índice dentro del scroller) y coordenadas relativas (0–1) del punto
// bajo el cursor. Se busca entre todas las imágenes porque puede haber capas
// superpuestas (zonas de navegación) encima de la página.
async function capturePoint(x: number, y: number): Promise<AnchorPoint> {
  const point = await page.evaluate(
    ({ x, y }) => {
      const scroller =
        document.querySelector('.v-scroll') ?? document.querySelector('.h-scroll')
      if (!scroller) return null
      const images = Array.from(scroller.querySelectorAll('img'))
      let chosen: HTMLImageElement | null = null
      let best = Infinity
      let index = -1
      images.forEach((image, i) => {
        const rect = image.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const dx = Math.max(rect.left - x, 0, x - rect.right)
        const dy = Math.max(rect.top - y, 0, y - rect.bottom)
        const distance = dx * dx + dy * dy
        if (distance < best) {
          best = distance
          chosen = image
          index = i
        }
      })
      if (!chosen) return null
      const rect = (chosen as HTMLImageElement).getBoundingClientRect()
      return { index, u: (x - rect.left) / rect.width, v: (y - rect.top) / rect.height }
    },
    { x, y }
  )
  if (!point) throw new Error('No hay imagen bajo el cursor')
  return point
}

// Posición en pantalla del punto (u,v) de la imagen capturada.
async function pointOnScreen(point: AnchorPoint) {
  return page.evaluate(({ index, u, v }) => {
    const scroller = document.querySelector('.v-scroll') ?? document.querySelector('.h-scroll')
    if (!scroller) return null
    const images = Array.from(scroller.querySelectorAll('img'))
    const image = images[index]
    if (!image) return null
    const rect = image.getBoundingClientRect()
    return { x: rect.left + u * rect.width, y: rect.top + v * rect.height }
  }, point)
}

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'mreader-zoom-e2e-'))
  await createFixtures(join(dataDir, 'fixtures'))
  app = await electron.launch({
    args: ['.'],
    cwd: projectRoot,
    env: { ...process.env, MANGA_READER_DATA_DIR: dataDir }
  })
  page = await app.firstWindow()
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  await page.waitForSelector('.sidebar', { state: 'visible' })
  await page.evaluate((paths) => window.mangaAPI.importPaths(paths), [
    join(dataDir, 'fixtures', 'Manga de prueba')
  ])
  await expect(page.locator('.manga-card')).toHaveCount(1)
  await page.locator('.manga-card').first().click()
  await expect(page.locator('.reader')).toBeVisible()
  await expect(page.locator('.page-counter')).toHaveText('1 / 2')
  await page.mouse.move(640, 360)
})

test.afterAll(async () => {
  if (app) await app.close().catch(() => undefined)
  await rm(dataDir, { recursive: true, force: true })
})

test('zoom con Ctrl + rueda en modo vertical', async () => {
  test.setTimeout(120_000)
  await expect(page.locator('.zoom-value')).toHaveText('100%')

  // Rueda hacia adelante con Ctrl: amplía sin cambiar de página.
  const anchorPoint = await capturePoint(640, 360)
  await wheelZoom(-240)
  await expect(page.locator('.zoom-value')).toHaveText('133%')
  await expect(page.locator('.page-counter')).toHaveText('1 / 2')

  // El punto que estaba bajo el cursor sigue bajo el cursor (±3 px).
  await expect
    .poll(async () => {
      const screen = await pointOnScreen(anchorPoint)
      if (!screen) return 999
      return Math.max(Math.abs(screen.x - 640), Math.abs(screen.y - 360))
    })
    .toBeLessThan(3)

  // El contenido se desplazó para mantener el anclaje.
  await expect
    .poll(() => page.locator('.v-scroll').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(40)

  // Rueda hacia atrás con Ctrl: vuelve a 100% y recupera la posición.
  await wheelZoom(240)
  await expect(page.locator('.zoom-value')).toHaveText('100%')
  await expect
    .poll(() => page.locator('.v-scroll').evaluate((el) => el.scrollTop))
    .toBeLessThan(5)

  // Sin Ctrl, la rueda conserva su comportamiento: desplaza y cambia de página.
  await page.mouse.wheel(0, 1600)
  await expect(page.locator('.page-counter')).toHaveText('2 / 2')
  await expect(page.locator('.zoom-value')).toHaveText('100%')
  await page.mouse.wheel(0, -1600)
  await expect(page.locator('.page-counter')).toHaveText('1 / 2')

  expect(runtimeErrors).toEqual([])
})

test('zoom con Ctrl + rueda en modo manga, límites y navegación', async () => {
  test.setTimeout(120_000)
  await page.getByRole('button', { name: 'Cambiar a modo manga' }).click()
  // El clic deja el cursor sobre la barra superior: se recentra para que el
  // anclaje del zoom use un punto de lectura real.
  await page.mouse.move(640, 360)
  await expect(page.locator('.h-image')).toHaveCount(2)
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 2')
  await expect(page.locator('.zoom-value')).toHaveText('100%')

  // Ampliar: las zonas de navegación desaparecen y no hay cambio de página.
  const anchorPoint = await capturePoint(640, 360)
  await wheelZoom(-200)
  await expect(page.locator('.zoom-value')).toHaveText('127%')
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 2')
  await expect(page.locator('.h-nav-zone')).toHaveCount(0)

  // El punto que estaba bajo el cursor sigue bajo el cursor (±3 px).
  await expect
    .poll(async () => {
      const screen = await pointOnScreen(anchorPoint)
      if (!screen) return 999
      return Math.max(Math.abs(screen.x - 640), Math.abs(screen.y - 360))
    })
    .toBeLessThan(3)

  await expect
    .poll(() => page.locator('.h-scroll').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(40)

  // Reducir: se recupera el 100% y las zonas de navegación vuelven.
  await wheelZoom(200)
  await expect(page.locator('.zoom-value')).toHaveText('100%')
  await expect(page.locator('.h-nav-zone')).toHaveCount(2)

  // Límite superior: 300% y no pasa nada al insistir.
  await wheelZoom(-1200)
  await expect(page.locator('.zoom-value')).toHaveText('300%')
  await wheelZoom(-1200)
  await expect(page.locator('.zoom-value')).toHaveText('300%')

  // Límite inferior: 50% y no baja más.
  await wheelZoom(1200)
  await expect(page.locator('.zoom-value')).toHaveText('71%')
  await wheelZoom(2400)
  await expect(page.locator('.zoom-value')).toHaveText('50%')
  await wheelZoom(1200)
  await expect(page.locator('.zoom-value')).toHaveText('50%')

  // El zoom no altera el progreso de lectura.
  await page.keyboard.press('0')
  await expect(page.locator('.zoom-value')).toHaveText('100%')
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 2')

  expect(runtimeErrors).toEqual([])
})
