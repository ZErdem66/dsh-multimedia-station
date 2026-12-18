import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'

const root = dirname(import.meta.dirname)
const outdir = join(root, 'dist')
const { scripts, devDependencies, ...manifest } = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
)

// Only distribute explicitly named runtime files, never a user's local state.
await rm(outdir, { recursive: true, force: true })
const options = { absWorkingDir: root, bundle: true, target: 'es2022', outdir } as const
await build({
  ...options,
  entryPoints: ['index.js', 'lib/core.js'],
  outbase: '.',
  platform: 'node',
  format: 'esm',
})
await build({
  ...options,
  entryPoints: ['client.js'],
  platform: 'browser',
  format: 'iife',
})
for (const file of [
  'scripts/image-studio.mjs',
  'README.md',
  'icon.svg',
  'cordis.patch.yml',
  'locale/en.json',
  'locale/zh.json',
  'skill/image-studio/SKILL.md',
  'skill/audio-studio/SKILL.md',
  'AUDIO.md',
]) {
  const target = join(outdir, file)
  await mkdir(dirname(target), { recursive: true })
  await copyFile(join(root, file), target)
}
await writeFile(join(outdir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
