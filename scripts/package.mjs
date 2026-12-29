import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'

const pluginDir = 'plugins/username-only'
const distDir = 'build/dist'

const manifestBytes = await readFile(`${pluginDir}/manifest.json`)
const manifest = JSON.parse(manifestBytes.toString('utf8'))
const scriptName = manifest.dist?.script ?? 'index.js'
const scriptBytes = await readFile(`${pluginDir}/build/js/index.js`)

await rm(distDir, { recursive: true, force: true })
await mkdir(distDir, { recursive: true })

const archiveName = `${manifest.id}@${manifest.version}.zip`
const archivePath = `${distDir}/${archiveName}`

const zipped = zipSync(
	{
		'manifest.json': new Uint8Array(manifestBytes),
		[scriptName]: new Uint8Array(scriptBytes),
	},
	{ level: 9 },
)

await writeFile(archivePath, zipped)
console.log(
	`Packaged ${archivePath} (${zipped.byteLength} bytes, script ${scriptBytes.byteLength} bytes)`,
)
