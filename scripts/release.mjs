import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const RELEASE_TYPES = new Set(['patch', 'minor', 'major'])
const incoming = (process.argv[2] ?? '').trim()

if (!incoming) {
  console.error('Uso: node scripts/release.mjs <patch|minor|major|x.y.z>')
  process.exit(1)
}

const status = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()
if (status) {
  console.error('El árbol de trabajo tiene cambios sin confirmar.')
  console.error('Confirma los cambios de la versión antes de ejecutar el salto de versión.')
  process.exit(1)
}

const packageUrl = new URL('../package.json', import.meta.url)
const lockUrl = new URL('../package-lock.json', import.meta.url)
const changelogUrl = new URL('../CHANGELOG.md', import.meta.url)
const pbxprojUrl = new URL('../ios/MangaReader/MangaReader.xcodeproj/project.pbxproj', import.meta.url)

const pkg = JSON.parse(readFileSync(packageUrl, 'utf8'))
const lock = JSON.parse(readFileSync(lockUrl, 'utf8'))
const changelog = readFileSync(changelogUrl, 'utf8')

const current = pkg.version
let next

if (/^\d+\.\d+\.\d+$/.test(incoming)) {
  next = incoming
} else if (RELEASE_TYPES.has(incoming)) {
  const [major, minor, patch] = current.split('.').map(Number)
  if (incoming === 'major') next = `${major + 1}.0.0`
  else if (incoming === 'minor') next = `${major}.${minor + 1}.0`
  else next = `${major}.${minor}.${patch + 1}`
} else {
  console.error(`Tipo de versión no válido: «${incoming}». Usa patch, minor, major o x.y.z.`)
  process.exit(1)
}

if (next === current) {
  console.error(`La versión nueva debe ser distinta de la actual (${current}).`)
  process.exit(1)
}

const unreleasedHeading = '## [Unreleased]'
const unreleasedIndex = changelog.indexOf(unreleasedHeading)
if (unreleasedIndex === -1) {
  console.error('CHANGELOG.md no contiene la sección ## [Unreleased].')
  process.exit(1)
}

const contentStart = changelog.indexOf('\n', unreleasedIndex) + 1
const nextSection = changelog.indexOf('\n## ', contentStart)
const unreleasedBody = changelog
  .slice(contentStart, nextSection === -1 ? undefined : nextSection)
  .trim()

if (!unreleasedBody) {
  console.error('La sección [Unreleased] está vacía. Añade ahí los cambios antes de publicar.')
  process.exit(1)
}

const now = new Date()
const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
  now.getDate()
).padStart(2, '0')}`
const before = changelog.slice(0, unreleasedIndex)
const after = nextSection === -1 ? '' : changelog.slice(nextSection + 1)
const updatedChangelog = `${before}${unreleasedHeading}\n\n## [${next}] - ${date}\n\n${unreleasedBody}\n\n${after}`

const pbxproj = readFileSync(pbxprojUrl, 'utf8')
const [major, minor, patch] = next.split('.').map(Number)
const buildNumber = String(major * 10000 + minor * 100 + patch)

pkg.version = next
lock.version = next
if (lock.packages?.['']) lock.packages[''].version = next

writeFileSync(packageUrl, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
writeFileSync(lockUrl, `${JSON.stringify(lock, null, 2)}\n`, 'utf8')
writeFileSync(changelogUrl, updatedChangelog, 'utf8')
writeFileSync(
  pbxprojUrl,
  pbxproj
    .replace(/MARKETING_VERSION = \d+\.\d+\.\d+;/g, `MARKETING_VERSION = ${next};`)
    .replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${buildNumber};`),
  'utf8'
)

execFileSync(
  'git',
  [
    'add',
    'package.json',
    'package-lock.json',
    'CHANGELOG.md',
    'ios/MangaReader/MangaReader.xcodeproj/project.pbxproj'
  ],
  { stdio: 'inherit' }
)
execFileSync('git', ['commit', '-m', `chore(release): v${next}`], { stdio: 'inherit' })
execFileSync('git', ['tag', '-a', `v${next}`, '-m', `Manga Reader v${next}`], {
  stdio: 'inherit'
})

console.log('')
console.log(`Versión v${next} preparada y etiquetada.`)
console.log('Sube el commit y la etiqueta para publicar:')
console.log('  git push --follow-tags')
