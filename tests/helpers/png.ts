import { deflateSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

export interface PngOptions {
  width: number
  height: number
  color: [number, number, number]
  accent?: [number, number, number]
}

/**
 * Genera un PNG RGB válido sin dependencias externas.
 * Incluye una franja superior de otro color para que las páginas se distingan a simple vista.
 */
export function createPng({ width, height, color, accent }: PngOptions): Buffer {
  const bytesPerRow = width * 3 + 1
  const raw = Buffer.alloc(bytesPerRow * height)

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * bytesPerRow
    raw[rowStart] = 0
    for (let x = 0; x < width; x += 1) {
      const useAccent = accent !== undefined && y < Math.max(2, Math.floor(height * 0.12))
      const [r, g, b] = useAccent ? accent : color
      const offset = rowStart + 1 + x * 3
      raw[offset] = r
      raw[offset + 1] = g
      raw[offset + 2] = b
    }
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  header[10] = 0
  header[11] = 0
  header[12] = 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

export const PAGE_COLORS: Array<[number, number, number]> = [
  [48, 54, 66],
  [64, 52, 60],
  [46, 60, 58],
  [58, 58, 48],
  [52, 46, 64]
]

export function pagePng(index: number, width = 600, height = 900): Buffer {
  return createPng({
    width,
    height,
    color: PAGE_COLORS[index % PAGE_COLORS.length],
    accent: [139, 124, 246]
  })
}

export function coverPng(index = 0): Buffer {
  return createPng({
    width: 600,
    height: 900,
    color: PAGE_COLORS[index % PAGE_COLORS.length],
    accent: [245, 185, 66]
  })
}
