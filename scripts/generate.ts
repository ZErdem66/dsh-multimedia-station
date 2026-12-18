import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'

const root = dirname(import.meta.dirname)
const write = process.argv.includes('--write')
for (const [source, output, browser] of [
  ['src/audiocpp/host.ts', 'lib/audio.js', false],
  ['src/image/core.ts', 'lib/core.js', false],
  ['src/shared/tasks.ts', 'lib/tasks.js', false],
  ['src/client/panel.js', 'client.js', true],
] as const) {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [source],
    outfile: output,
    write: false,
    bundle: true,
    target: 'es2022',
    platform: browser ? 'browser' : 'node',
    format: browser ? 'iife' : 'esm',
    charset: 'utf8',
    banner: { js: `// Generated from ${source} by npm run generate. Edit the source instead.` },
  })
  const artifact = result.outputFiles[0]
  if (!artifact) throw new Error(`Missing build output for ${source}`)
  const path = join(root, output)
  if (write) await writeFile(path, artifact.contents)
  else if ((await readFile(path, 'utf8')).replaceAll('\r\n', '\n') !== artifact.text)
    throw new Error(`${output} is stale. Run npm run generate and commit the result.`)
}
