import { readFileSync, writeFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')

const version = pkg.version
const heading = `## [${version}]`
const start = changelog.indexOf(heading)

let body
if (start === -1) {
  body = `Cambios de la versión ${version}. Consulta el historial completo en CHANGELOG.md.`
} else {
  const contentStart = changelog.indexOf('\n', start) + 1
  const nextHeading = changelog.indexOf('\n## ', contentStart)
  body = changelog.slice(contentStart, nextHeading === -1 ? undefined : nextHeading).trim()
  if (!body) body = `Cambios de la versión ${version}.`
}

const notes = `# Manga Reader v${version}\n\n${body}\n`
writeFileSync(new URL('../release-notes.md', import.meta.url), notes, 'utf8')
console.log(`Notas de la versión v${version} preparadas en release-notes.md`)
