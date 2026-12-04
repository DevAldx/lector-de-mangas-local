import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const tag = process.env.GITHUB_REF_NAME ?? process.argv[2] ?? ''

if (!tag) {
  console.error('Uso: node scripts/check-version.mjs <etiqueta> (o define GITHUB_REF_NAME)')
  process.exit(1)
}

const expected = `v${pkg.version}`
if (tag !== expected) {
  console.error(`La etiqueta «${tag}» no coincide con la versión de package.json (${expected}).`)
  console.error('Sube la versión antes de publicar, por ejemplo: npm.cmd run release:patch')
  process.exit(1)
}

console.log(`Versión correcta: ${expected}`)
