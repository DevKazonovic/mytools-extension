import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = path.join(ROOT, 'src')
const DIST = path.join(ROOT, 'dist')

const problems = []
const fail = (message) => problems.push(message)

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function pngSize(file) {
  const head = Buffer.alloc(24)
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, head, 0, 24, 0)
  fs.closeSync(fd)
  if (head.toString('ascii', 1, 4) !== 'PNG') return null
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) }
}

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')]
  })
}

const manifest = readJson(path.join(SRC, 'manifest.json'))
const files = walk(SRC).filter((file) => !path.basename(file).startsWith('.'))
const exists = (file) => fs.existsSync(path.join(SRC, file.replace(/^\//, '')))

if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) fail(`version "${manifest.version}" is not major.minor.patch`)
if (manifest.manifest_version !== 3) fail('manifest_version must be 3')
if (!manifest.name || manifest.name.length > 75) fail('name must be 1 to 75 characters')
if (!manifest.description || manifest.description.length > 132) fail(`description must be 1 to 132 characters, it has ${manifest.description?.length ?? 0}`)

for (const [size, file] of Object.entries(manifest.icons)) {
  if (!exists(file)) {
    fail(`icon ${file} is missing`)
    continue
  }
  const dimensions = pngSize(path.join(SRC, file))
  if (!dimensions) fail(`icon ${file} is not a PNG`)
  else if (dimensions.width !== Number(size) || dimensions.height !== Number(size)) fail(`icon ${file} is ${dimensions.width}x${dimensions.height}, expected ${size}x${size}`)
}

const background = fs.readFileSync(path.join(SRC, manifest.background.service_worker), 'utf8')
const imported = [...background.matchAll(/importScripts\(([^)]*)\)/g)].flatMap((call) => [...call[1].matchAll(/'([^']+)'/g)].map((name) => name[1]))

const { tools } = await import(pathToFileURL(path.join(SRC, 'tools', 'index.js')).href)
const ids = new Set()
for (const tool of tools) {
  for (const field of ['id', 'site', 'folder', 'name', 'note']) if (!tool[field]) fail(`a tool in tools/index.js has no ${field}`)
  if (ids.has(tool.id)) fail(`two tools in tools/index.js share the id "${tool.id}"`)
  ids.add(tool.id)
}

const referenced = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  manifest.devtools_page,
  ...Object.values(manifest.action.default_icon || {}),
  ...(manifest.content_scripts || []).flatMap((block) => [...(block.js || []), ...(block.css || [])]),
  ...(manifest.web_accessible_resources || []).flatMap((block) => block.resources),
  ...imported,
  ...tools.flatMap((tool) => [
    `tools/${tool.folder}/view.html`,
    `tools/${tool.folder}/view.js`,
    `tools/${tool.folder}/icon.svg`,
    ...(tool.scripts || []).map((file) => `tools/${file}`),
  ]),
].filter(Boolean)
for (const file of new Set(referenced)) if (!exists(file)) fail(`${file} is referenced but missing`)

const maps = files.filter((file) => file.endsWith('.map'))
if (maps.length) fail(`remove before packaging: ${maps.join(', ')}`)

const risky = ['tabs', 'webRequest', 'declarativeNetRequestFeedback', 'debugger', '<all_urls>', '*://*/*']
for (const permission of [...(manifest.permissions || []), ...(manifest.host_permissions || [])]) {
  if (risky.includes(permission)) fail(`permission "${permission}" will slow store review, drop it if unused`)
}

if (problems.length) {
  console.error('Package validation failed:')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

fs.mkdirSync(DIST, { recursive: true })
const zipPath = path.join(DIST, `mytools-${manifest.version}.zip`)
fs.rmSync(zipPath, { force: true })
execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '.*', '-x', '*/.*'], { cwd: SRC })

const size = fs.statSync(zipPath).size
console.log(`${manifest.version}  ${files.length} files  ${(size / 1024).toFixed(1)} KB`)
console.log(path.relative(process.cwd(), zipPath))
