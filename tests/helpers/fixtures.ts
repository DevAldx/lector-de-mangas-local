import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import { PDFDocument, rgb } from 'pdf-lib'
import { pagePng } from './png'

export interface Fixtures {
  root: string
  folderPath: string
  archivePath: string
  pdfPath: string
  emptyFolderPath: string
  brokenArchivePath: string
  brokenPdfPath: string
}

async function createPdf(path: string): Promise<void> {
  const document = await PDFDocument.create()
  for (let index = 0; index < 2; index += 1) {
    const page = document.addPage([600, 900])
    page.drawRectangle({
      x: 60,
      y: 120,
      width: 480,
      height: 600,
      color: rgb(0.25, 0.2, 0.45)
    })
    page.drawText(`Pagina ${index + 1}`, {
      x: 80,
      y: 780,
      size: 36,
      color: rgb(1, 1, 1)
    })
  }
  await writeFile(path, await document.save())
}

export async function createFixtures(root: string): Promise<Fixtures> {
  const folderPath = join(root, 'Manga de prueba')
  await mkdir(join(folderPath, 'Capítulo 01'), { recursive: true })
  await mkdir(join(folderPath, 'Capítulo 02'), { recursive: true })

  await writeFile(join(folderPath, 'Capítulo 01', '001.png'), pagePng(0))
  await writeFile(join(folderPath, 'Capítulo 01', '002.png'), pagePng(1))
  await writeFile(join(folderPath, 'Capítulo 02', '001.png'), pagePng(2))
  await writeFile(join(folderPath, 'Capítulo 02', '002.png'), pagePng(3))
  await writeFile(join(folderPath, 'Capítulo 02', '003.png'), pagePng(4))

  const archivePath = join(root, 'Tomo único.cbz')
  const zip = new AdmZip()
  zip.addFile('001.png', pagePng(1, 640, 960))
  zip.addFile('002.png', pagePng(2, 640, 960))
  zip.addFile('003.png', pagePng(3, 640, 960))
  zip.writeZip(archivePath)

  const pdfPath = join(root, 'PDF de prueba.pdf')
  await createPdf(pdfPath)

  const emptyFolderPath = join(root, 'Sin imágenes')
  await mkdir(emptyFolderPath, { recursive: true })
  await writeFile(join(emptyFolderPath, 'nota.txt'), 'no hay imágenes aquí', 'utf8')

  const brokenArchivePath = join(root, 'Roto.cbz')
  await writeFile(brokenArchivePath, 'esto no es un zip', 'utf8')

  const brokenPdfPath = join(root, 'PDF roto.pdf')
  await writeFile(brokenPdfPath, 'esto no es un pdf', 'utf8')

  return {
    root,
    folderPath,
    archivePath,
    pdfPath,
    emptyFolderPath,
    brokenArchivePath,
    brokenPdfPath
  }
}
