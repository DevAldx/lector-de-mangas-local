import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createFixtures, type Fixtures } from '../helpers/fixtures'

const projectRoot = resolve(__dirname, '..', '..')

let dataDir: string
let fixtures: Fixtures
let app: ElectronApplication
let page: Page
const runtimeErrors: string[] = []

async function launch(): Promise<void> {
  app = await electron.launch({
    args: ['.'],
    cwd: projectRoot,
    env: {
      ...process.env,
      MANGA_READER_DATA_DIR: dataDir
    }
  })
  page = await app.firstWindow()
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  await page.waitForSelector('.sidebar', { state: 'visible' })
}

async function close(): Promise<void> {
  await app.close()
}

async function openMangaOptions(title: string): Promise<void> {
  const card = page.locator('.manga-card').filter({
    has: page.locator('.card-title', { hasText: title })
  })
  await card.hover()
  await card.locator('.card-options').click({ force: true })
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'mreader-e2e-'))
  fixtures = await createFixtures(join(dataDir, 'fixtures'))
})

test.afterAll(async () => {
  if (app) await app.close().catch(() => undefined)
  await rm(dataDir, { recursive: true, force: true })
})

test('flujo completo de biblioteca y lectura', async ({}, testInfo) => {
  test.setTimeout(120_000)

  await launch()
  await expect(page.locator('.titlebar')).toContainText('Manga Reader')
  await expect(page.locator('.titlebar-brand img')).toBeVisible()
  await expect
    .poll(() =>
      page.locator('.titlebar-brand img').evaluate((image: HTMLImageElement) => image.naturalWidth > 0)
    )
    .toBe(true)
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tu biblioteca está vacía' })).toBeVisible()

  await page.locator('.view-actions .import-button').click()
  await expect(page.locator('.import-menu')).toContainText('Archivos CBZ / ZIP')
  await expect(page.locator('.import-menu')).toContainText('Archivos PDF')
  await expect(page.locator('.import-menu')).toContainText('Carpeta de manga')
  await page.screenshot({ path: testInfo.outputPath('00-biblioteca-vacia.png') })
  await page.keyboard.press('Escape')
  await expect(page.locator('.import-menu')).toHaveCount(0)

  const report = await page.evaluate(
    (paths) => window.mangaAPI.importPaths(paths),
    [fixtures.folderPath, fixtures.archivePath, fixtures.pdfPath]
  )
  expect(report.imported).toBe(3)
  expect(report.errors).toEqual([])
  await close()

  await launch()
  await expect(page.locator('.manga-card')).toHaveCount(3)
  await expect(page.locator('.card-title').filter({ hasText: 'Manga de prueba' })).toHaveCount(1)
  await expect(page.locator('.card-title').filter({ hasText: 'Tomo único' })).toHaveCount(1)
  await expect(page.locator('.card-title').filter({ hasText: 'PDF de prueba' })).toHaveCount(1)
  await expect(page.locator('.sidebar')).toContainText('3')
  await page.locator('.manga-cover img').first().waitFor({ state: 'visible' })
  await page.screenshot({ path: testInfo.outputPath('01-biblioteca.png') })

  const statusChip = (title: string) =>
    page.locator('.manga-card').filter({ hasText: title }).locator('.status-chip')

  await expect(statusChip('Manga de prueba')).toHaveValue('new')
  await expect(statusChip('Tomo único')).toHaveValue('new')
  await expect(statusChip('PDF de prueba')).toHaveValue('new')

  const layout = await page.evaluate(() => {
    const sidebar = document.querySelector('.sidebar')?.getBoundingClientRect()
    const main = document.querySelector('.main')?.getBoundingClientRect()
    const cover = document.querySelector('.manga-cover')?.getBoundingClientRect()
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      sidebarWidth: sidebar?.width ?? 0,
      mainWidth: main?.width ?? 0,
      coverRatio: cover ? cover.width / cover.height : 0
    }
  })
  expect(layout.sidebarWidth).toBeGreaterThanOrEqual(200)
  expect(layout.mainWidth).toBeGreaterThan(800)
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth)
  expect(layout.coverRatio).toBeCloseTo(2 / 3, 1)

  // --- Búsqueda y orden ---
  await page.getByRole('textbox', { name: 'Buscar mangas' }).fill('tomo')
  await expect(page.locator('.manga-card')).toHaveCount(1)
  await expect(page.locator('.card-title')).toHaveText('Tomo único')
  await page.getByRole('button', { name: 'Limpiar búsqueda' }).click()
  await expect(page.locator('.manga-card')).toHaveCount(3)

  await page.locator('.sort-select select').selectOption('title')
  await expect(page.locator('.card-title').first()).toHaveText('Manga de prueba')
  await expect
    .poll(() => page.evaluate(() => window.mangaAPI.getState().then((state) => state.settings.sortBy)))
    .toBe('title')

  // --- Estado manual: se guarda y no lo pisa la lectura ---
  await statusChip('Tomo único').selectOption('completed')
  await expect(statusChip('Tomo único')).toHaveValue('completed')
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.mangaAPI
          .getState()
          .then((state) => state.mangas.find((manga) => manga.title === 'Tomo único')?.status)
      )
    )
    .toBe('completed')

  await page.locator('.manga-card').filter({ hasText: 'Tomo único' }).click()
  await expect(page.locator('.reader')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).toHaveCount(0)
  await expect(statusChip('Tomo único')).toHaveValue('completed')

  // --- Lector vertical y memoria de página ---
  await page.locator('.manga-card').filter({ hasText: 'Manga de prueba' }).click()
  await expect(page.locator('.reader')).toBeVisible()
  await expect(page.locator('.page-counter')).toHaveText('1 / 2')
  await expect(page.locator('.chapter-select option:checked')).toHaveText('Capítulo 01')
  await page.screenshot({ path: testInfo.outputPath('02-lector-vertical.png') })

  await page.locator('.v-scroll').focus()
  await page.keyboard.press('End')
  await expect(page.locator('.page-counter')).toHaveText('2 / 2')
  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).toHaveCount(0)
  await expect(page.locator('.manga-card').filter({ hasText: 'Manga de prueba' })).toContainText('100%')
  await expect(statusChip('Manga de prueba')).toHaveValue('reading')

  await page.locator('.manga-card').filter({ hasText: 'Manga de prueba' }).click()
  await expect(page.locator('.page-counter')).toHaveText('2 / 2')

  // --- Modo manga: doble página, derecha a izquierda y giro 3D ---
  await page.getByRole('button', { name: 'Cambiar a modo manga' }).click()
  await expect(page.locator('.h-image')).toHaveCount(2)
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 2')
  const fitted = await page.evaluate(() => {
    const stage = document.querySelector('.reader-stage')?.getBoundingClientRect()
    const left = document.querySelector('.h-image.is-left')?.getBoundingClientRect()
    const right = document.querySelector('.h-image.is-right')?.getBoundingClientRect()
    return {
      stageWidth: stage?.width ?? 0,
      stageHeight: stage?.height ?? 0,
      left: left && { left: left.left, right: left.right, width: left.width, height: left.height },
      right: right && { left: right.left, right: right.right, width: right.width, height: right.height }
    }
  })
  expect(fitted.left).toBeDefined()
  expect(fitted.right).toBeDefined()
  expect(fitted.right!.width).toBeLessThanOrEqual(fitted.stageWidth + 1)
  expect(fitted.right!.height).toBeLessThanOrEqual(fitted.stageHeight + 1)
  expect(Math.abs(fitted.left!.right - fitted.right!.left)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('03-lector-manga.png') })

  await page.locator('.chapter-select').selectOption({ label: 'Capítulo 02' })
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 3')

  // En modo manga, la flecha izquierda avanza y la derecha retrocede.
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.page-counter')).toHaveText('3 / 3')
  await expect(page.locator('.manga-leaf')).toBeVisible()
  await expect(page.locator('.manga-leaf')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 3')
  await expect(page.locator('.manga-leaf')).toBeVisible()
  await expect(page.locator('.manga-leaf')).toHaveCount(0)

  await page.getByRole('button', { name: 'Aumentar zoom' }).click()
  await expect(page.locator('.zoom-value')).toHaveText('110%')

  await page.keyboard.press('f')
  await expect
    .poll(() => page.evaluate(() => window.mangaAPI.getWindowState().then((state) => state.fullscreen)))
    .toBe(true)
  await expect(page.locator('.titlebar')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect
    .poll(() => page.evaluate(() => window.mangaAPI.getWindowState().then((state) => state.fullscreen)))
    .toBe(false)
  await expect(page.locator('.reader')).toBeVisible()
  await expect(page.locator('.titlebar')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).toHaveCount(0)

  // --- Favoritos ---
  await openMangaOptions('Manga de prueba')
  await page.locator('.status-option[data-status="paused"]').click()
  await expect(page.locator('.status-option[data-status="paused"]')).toHaveAttribute(
    'aria-checked',
    'true'
  )
  await page.locator('.option-row-button').click({ force: true })
  await expect(page.locator('.switch')).toHaveClass(/on/)
  await page.getByRole('dialog').locator('.modal-footer').getByRole('button', { name: 'Cerrar' }).click()
  await expect(statusChip('Manga de prueba')).toHaveValue('paused')

  await page.getByRole('button', { name: /Favoritos/ }).click()
  await expect(page.getByRole('heading', { name: 'Favoritos', exact: true })).toBeVisible()
  await expect(page.locator('.manga-card')).toHaveCount(1)
  await expect(page.locator('.card-title')).toHaveText('Manga de prueba')

  // --- Colecciones ---
  await page.getByRole('button', { name: 'Nueva colección' }).click()
  await page.locator('#collection-name').fill('Shōnen')
  await page.getByRole('button', { name: 'Crear colección' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.collection-row')).toContainText('Shōnen')

  await page.locator('.collection-row').filter({ hasText: 'Shōnen' }).locator('.collection-select').click()
  await expect(page.getByRole('heading', { name: 'Shōnen' })).toBeVisible()
  await expect(page.getByText('Esta colección está vacía')).toBeVisible()
  await page.locator('.empty-actions').getByRole('button', { name: 'Añadir mangas' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('.picker-count')).toHaveText('0 seleccionados')
  await page.getByRole('button', { name: 'Seleccionar todos', exact: true }).click()
  await expect(page.locator('.picker-count')).toHaveText('3 seleccionados')
  await page.getByRole('button', { name: 'Deseleccionar todos', exact: true }).click()
  await expect(page.locator('.picker-count')).toHaveText('0 seleccionados')
  await page.locator('.picker-row').filter({ hasText: 'Manga de prueba' }).locator('input').check()
  await expect(page.locator('.picker-count')).toHaveText('1 seleccionado')
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.manga-card')).toHaveCount(1)
  await page.screenshot({ path: testInfo.outputPath('04-coleccion.png') })

  // El manga añadido desde la colección aparece marcado también en sus opciones.
  await page.getByRole('button', { name: /Biblioteca/ }).click()
  await openMangaOptions('Manga de prueba')
  await expect(page.locator('.check-row input').first()).toBeChecked()
  await page.getByRole('dialog').locator('.modal-footer').getByRole('button', { name: 'Cerrar' }).click()

  // --- Ajustes y acento ---
  await page.getByRole('button', { name: 'Ajustes' }).click()
  const appVersion = await page.evaluate(() => window.mangaAPI.getAppInfo().then((info) => info.version))
  await expect(page.getByRole('heading', { name: 'Versión y actualizaciones' })).toBeVisible()
  await expect(page.locator('.settings-version-heading')).toContainText(`v${appVersion}`)
  await expect(page.getByRole('button', { name: 'Ver versiones' })).toBeVisible()
  await page.getByRole('button', { name: 'Usar color #5b9dff' }).click()
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()))
    .toBe('#5b9dff')
  await page.getByRole('button', { name: 'Manga', exact: true }).click()
  await page.screenshot({ path: testInfo.outputPath('05-ajustes.png') })
  await page.getByRole('dialog').locator('.modal-footer').getByRole('button', { name: 'Cerrar' }).click()

  // --- Historial ---
  await page.getByRole('button', { name: /Historial/ }).click()
  await expect(page.getByRole('heading', { name: 'Historial', exact: true })).toBeVisible()
  await expect(page.locator('.history-row')).toHaveCount(3)
  await expect(page.locator('.history-row').first()).toContainText('Capítulo 02')
  await page.screenshot({ path: testInfo.outputPath('06-historial.png') })

  // --- Persistencia entre reinicios ---
  await close()
  await launch()
  await expect(page.locator('.collection-row')).toContainText('Shōnen')
  await expect(page.getByRole('button', { name: /Favoritos/ })).toContainText('1')
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()))
    .toBe('#5b9dff')

  await page.locator('.manga-card').filter({ hasText: 'Manga de prueba' }).click()
  await expect(page.locator('.reader')).toBeVisible()
  await expect(page.locator('.h-image')).toHaveCount(2)
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 3')
  await expect(page.locator('.chapter-select option:checked')).toHaveText('Capítulo 02')
  await page.keyboard.press('Escape')

  // --- Eliminar colección ---
  await page.locator('.collection-row').filter({ hasText: 'Shōnen' }).hover()
  await page
    .locator('.collection-row')
    .filter({ hasText: 'Shōnen' })
    .locator('.collection-delete')
    .click({ force: true })
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar colección', exact: true }).click()
  await expect(page.locator('.collection-row')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible()

  // --- Lectura de un PDF importado ---
  await page.locator('.manga-card').filter({ hasText: 'PDF de prueba' }).click()
  await expect(page.locator('.reader')).toBeVisible()
  await expect(page.locator('.page-counter')).toHaveText('1–2 / 2')
  await expect
    .poll(() =>
      page.locator('.h-image').evaluateAll((images) =>
        images.every((image) => {
          const img = image as HTMLImageElement
          return img.complete && img.naturalWidth > 0
        })
      )
    )
    .toBe(true)
  await expect
    .poll(() =>
      page.locator('.h-image.is-right').evaluate((img: HTMLImageElement) => img.src.endsWith('/0'))
    )
    .toBe(true)
  await expect
    .poll(() =>
      page.locator('.h-image.is-left').evaluate((img: HTMLImageElement) => img.src.endsWith('/1'))
    )
    .toBe(true)
  await page.screenshot({ path: testInfo.outputPath('07-lector-pdf.png') })
  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).toHaveCount(0)

  // --- Eliminar un manga de la biblioteca ---
  await openMangaOptions('Tomo único')
  await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await expect(page.getByRole('dialog')).toContainText('Tomo único')
  await page.getByRole('dialog').getByRole('button', { name: 'Quitar manga', exact: true }).click()
  await expect(page.locator('.manga-card')).toHaveCount(2)
  await expect(page.locator('.card-title').filter({ hasText: 'Manga de prueba' })).toHaveCount(1)
  await expect(page.locator('.card-title').filter({ hasText: 'PDF de prueba' })).toHaveCount(1)

  expect(runtimeErrors).toEqual([])
})

test('el servidor embebido sirve la biblioteca con token', async () => {
  test.setTimeout(120_000)
  if (app) await app.close().catch(() => undefined)
  await launch()

  const port = 40000 + Math.floor(Math.random() * 20000)
  const started = await page.evaluate(async (chosenPort) => {
    await window.mangaAPI.updateServerConfig({ port: chosenPort })
    return window.mangaAPI.startServer()
  }, port)

  expect(started.status).toBe('running')
  expect(started.urls.length).toBeGreaterThan(0)

  try {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`)
    expect(health.status).toBe(200)

    const denied = await fetch(`http://127.0.0.1:${port}/api/state`)
    expect(denied.status).toBe(401)

    const authorized = await fetch(`http://127.0.0.1:${port}/api/state`, {
      headers: { authorization: `Bearer ${started.token}` }
    })
    expect(authorized.status).toBe(200)
    const library = (await authorized.json()) as {
      mangas: Array<{ id: string; coverUrl: string | null }>
    }
    expect(library.mangas.length).toBeGreaterThan(0)

    const cover = library.mangas.find((manga) => manga.coverUrl)?.coverUrl
    expect(cover).toBeTruthy()
    const image = await fetch(
      `http://127.0.0.1:${port}${cover}?token=${encodeURIComponent(started.token)}`
    )
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toMatch(/^image\//)
  } finally {
    const stopped = await page.evaluate(() => window.mangaAPI.stopServer())
    expect(stopped.status).toBe('stopped')
  }
})

test('cerrar la ventana deja la app en segundo plano con el servidor activo', async () => {
  test.setTimeout(120_000)
  if (app) await app.close().catch(() => undefined)
  await launch()

  const port = 40000 + Math.floor(Math.random() * 20000)
  const started = await page.evaluate(async (chosenPort) => {
    await window.mangaAPI.updateServerConfig({ port: chosenPort })
    return window.mangaAPI.startServer()
  }, port)
  expect(started.status).toBe('running')

  // Cerrar la ventana (botón X): debe ocultarse, no destruirse.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].close()
  })
  const windowState = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return { count: BrowserWindow.getAllWindows().length, visible: win.isVisible(), destroyed: win.isDestroyed() }
  })
  expect(windowState.count).toBe(1)
  expect(windowState.visible).toBe(false)
  expect(windowState.destroyed).toBe(false)

  // La conexión con el iPhone sigue viva sin ventana visible.
  const health = await fetch(`http://127.0.0.1:${port}/api/health`)
  expect(health.status).toBe(200)

  // Volver a abrir desde la bandeja (mostrar ventana) y seguir usando la app.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].show()
  })
  await expect(page.locator('.sidebar')).toBeVisible()
})
