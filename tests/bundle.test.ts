import { execFileSync } from 'node:child_process'
import { copyFile, cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

const root = await mkdtemp(join(tmpdir(), 'station bundle '))
const read = (path: string) => readFile(join(root, path), 'utf8')
beforeAll(async () => {
  await cp('dist', root, { recursive: true })
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

test('bundle can be moved away from the checkout and loaded without npm dependencies', async () => {
  const manifest = JSON.parse(await read('package.json'))
  expect(manifest.devDependencies).toBeUndefined()
  expect(manifest.scripts).toBeUndefined()
  expect(await read(manifest.dsh.bundle.patch)).toContain(`name: '${manifest.name}'`)
  for (const locale of ['en', 'zh']) {
    expect(
      JSON.parse(await read(manifest.exports['./locale/*.json'].replace('*', locale))),
    ).toBeTruthy()
  }
  expect(await read(manifest.exports['./icon'])).toContain('<svg')
  await copyFile('scripts/host-selftest.mjs', join(root, 'scripts/host-selftest.mjs'))
  execFileSync(process.execPath, ['scripts/host-selftest.mjs'], { cwd: root, timeout: 20000 })
}, 25000)

test('client loader registers the guide, panel, and title under the bundle id', async () => {
  const manifest = JSON.parse(await read('package.json'))
  expect(manifest.dsh.client.platform).toBe('web')
  const load = vi.fn()
  runInNewContext(await read(manifest.exports['./client']), {
    window: { __ModuleLoader__: { load } },
  })
  expect(load).toHaveBeenCalledTimes(1)
  const module = load.mock.calls[0]?.[0]
  expect(module.id).toBe(manifest.name)
  const plugin = module.factory((name: string) => {
    expect(name).toBe('react')
    return { createElement: vi.fn() }
  })
  const register = vi.fn()
  const tab = vi.fn()
  const dictionaries = vi.fn()
  plugin.apply({
    effect: (fn: () => void) => fn(),
    slots: { inject: (_name: string, fn: () => void) => fn(), register },
    sidebarRightTabs: { register: tab },
    locale: { bind: () => (key: string) => key, register: dictionaries },
  })
  expect(dictionaries).toHaveBeenCalledWith(
    'imageStudio',
    expect.objectContaining({ en: expect.any(Object), zh: expect.any(Object) }),
  )
  expect(tab.mock.calls[0]?.[0]).toMatchObject({
    id: manifest.name,
    guide: [{ icon: expect.any(Function) }],
  })
  for (const name of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({ name, key: manifest.name }),
      expect.any(Function),
    )
  }
})
