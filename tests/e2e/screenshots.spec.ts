import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { _electron as electron, expect, test } from '@playwright/test'

// Capturas reales de la app para la documentación. No forma parte de la
// batería normal: se generan a mano con
//   CAPTURE_SCREENSHOTS=1 npx playwright test screenshots
const projectRoot = resolve(__dirname, '..', '..')
const outputDir = resolve(projectRoot, 'docs', 'screenshots')
const enabled = process.env.CAPTURE_SCREENSHOTS === '1'

test.skip(!enabled, 'Capturas manuales: define CAPTURE_SCREENSHOTS=1 para generarlas.')

interface Series {
  name: string
  chapters: Array<{ name: string; pages: number }>
  tint: [number, number, number]
}

const SERIES: Series[] = [
  {
    name: 'Aurora Nocturna',
    tint: [66, 84, 128],
    chapters: [
      { name: 'Capítulo 01', pages: 5 },
      { name: 'Capítulo 02', pages: 4 }
    ]
  },
  {
    name: 'Jardín de Cenizas',
    tint: [128, 82, 66],
    chapters: [{ name: 'Capítulo 01', pages: 4 }]
  }
]

function drawPage(series: Series, chapter: number, page: number): Buffer {
  const width = 800
  const height = 1200
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')

  // Papel y margen.
  ctx.fillStyle = '#f2eee4'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = `rgb(${series.tint[0]}, ${series.tint[1]}, ${series.tint[2]})`
  ctx.fillRect(0, 0, width, 90)

  ctx.fillStyle = '#f7f3ea'
  ctx.font = 'bold 34px sans-serif'
  ctx.fillText(`${series.name} · Capítulo ${String(chapter).padStart(2, '0')}`, 40, 58)

  // Viñetas.
  const panels: Array<[number, number, number, number]> = [
    [40, 130, 345, 330],
    [415, 130, 345, 330],
    [40, 490, 720, 300],
    [40, 820, 220, 320],
    [290, 820, 470, 320]
  ]
  panels.forEach(([x, y, w, h], index) => {
    const shade = 26 + ((index * 17 + page * 11) % 54)
    ctx.fillStyle = `rgb(${shade}, ${shade + (series.tint[0] % 24)}, ${shade + (series.tint[1] % 30)})`
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = '#1b1b20'
    ctx.lineWidth = 5
    ctx.strokeRect(x, y, w, h)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.beginPath()
    ctx.arc(x + w * (0.3 + ((index * 13) % 40) / 100), y + h * 0.45, Math.min(w, h) * 0.16, 0, Math.PI * 2)
    ctx.fill()
  })

  ctx.fillStyle = '#8b7cf6'
  ctx.fillRect(40, 1160, 720, 6)
  ctx.fillStyle = '#4b4b55'
  ctx.font = '22px sans-serif'
  ctx.fillText(`Página ${page}`, 40, 1150)
  ctx.textAlign = 'right'
  ctx.fillText('Manga Reader', 760, 1150)
  ctx.textAlign = 'left'

  return canvas.toBuffer('image/png')
}

async function createLibrary(root: string): Promise<void> {
  for (const series of SERIES) {
    for (let chapter = 1; chapter <= series.chapters.length; chapter += 1) {
      const pages = series.chapters[chapter - 1].pages
      const directory = join(root, series.name, series.chapters[chapter - 1].name)
      await mkdir(directory, { recursive: true })
      for (let page = 1; page <= pages; page += 1) {
        await writeFile(
          join(directory, `${String(page).padStart(3, '0')}.png`),
          drawPage(series, chapter, page)
        )
      }
    }
  }
}

test('capturas de la app de PC', async () => {
  test.setTimeout(180_000)
  await mkdir(outputDir, { recursive: true })

  const dataDir = await mkdtemp(join(tmpdir(), 'mreader-shots-'))
  const libraryDir = join(dataDir, 'biblioteca')
  await createLibrary(libraryDir)

  const app = await electron.launch({
    args: ['.'],
    cwd: projectRoot,
    env: { ...process.env, MANGA_READER_DATA_DIR: dataDir }
  })
  const page = await app.firstWindow()

  try {
    await page.waitForSelector('.sidebar', { state: 'visible' })
    await page.evaluate((paths) => window.mangaAPI.importPaths(paths), [
      ...SERIES.map((series) => join(libraryDir, series.name))
    ])
    await expect(page.locator('.manga-card')).toHaveCount(SERIES.length)
    // Portadas listas antes de la captura.
    await page.waitForTimeout(1200)
    await page.screenshot({ path: join(outputDir, 'biblioteca.png') })

    await page.locator('.manga-card').first().click()
    await expect(page.locator('.reader')).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(outputDir, 'lector-vertical.png') })

    // Zoom con Ctrl + rueda centrado en el cursor.
    await page.mouse.move(640, 360)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -240)
    await page.mouse.wheel(0, -120)
    await page.keyboard.up('Control')
    await expect(page.locator('.zoom-value')).not.toHaveText('100%')
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(outputDir, 'lector-zoom.png') })

    // Modo manga con doble página.
    await page.keyboard.press('0')
    await page.getByRole('button', { name: 'Cambiar a modo manga' }).click()
    await expect(page.locator('.h-image')).toHaveCount(2)
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(outputDir, 'lector-manga.png') })
  } finally {
    await app.close().catch(() => undefined)
    await rm(dataDir, { recursive: true, force: true })
  }
})
