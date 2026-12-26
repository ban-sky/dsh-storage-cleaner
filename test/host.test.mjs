import assert from 'node:assert/strict'
import { mkdir, writeFile, utimes, lstat, readFile, stat, symlink, rm, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apply, runAutoCleanCheck } from '../index.js'

const base = await mkdtemp(join(tmpdir(), 'dsh-storage-cleaner-'))
const HOME = join(base, 'home')
const DSH_HOME = join(base, 'dsh')
const OUTSIDE = join(base, 'outside')
const oldTime = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)

await mkdir(HOME, { recursive: true })
await mkdir(DSH_HOME, { recursive: true })
await mkdir(OUTSIDE, { recursive: true })

// Isolate the Host's path resolution from the machine running the tests.
process.env.HOME = HOME
process.env.USERPROFILE = HOME
process.env.DSH_HOME = DSH_HOME
process.env.XDG_CACHE_HOME = join(HOME, '.cache')
process.env.XDG_DATA_HOME = join(HOME, '.local', 'share')
process.env.XDG_CONFIG_HOME = join(HOME, '.config')
process.env.XDG_STATE_HOME = join(HOME, '.local', 'state')
process.env.npm_config_cache = join(HOME, '.npm')
delete process.env.NPM_CONFIG_CACHE
delete process.env.PNPM_HOME
delete process.env.PUB_CACHE
delete process.env.UV_CACHE_DIR
delete process.env.NUGET_PACKAGES
delete process.env.NUGET_HTTP_CACHE_PATH
delete process.env.ZIG_GLOBAL_CACHE_DIR
delete process.env.PLAYWRIGHT_BROWSERS_PATH
delete process.env.npm_config_devdir
delete process.env.NPM_CONFIG_DEVDIR
delete process.env.npm_package_config_node_gyp_devdir

const symlinkTestable = process.platform !== 'win32'

async function put(path, content, old = false) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
  if (old) await utimes(path, oldTime, oldTime)
}

try {
  // DSH state that must never be touched.
  await put(join(DSH_HOME, 'sessions', 'session.jsonl'), 'sessions must survive')
  await put(join(DSH_HOME, 'attachments', 'a.bin'), 'attachments must survive')
  await put(join(DSH_HOME, 'storages', 'sessions', 'x.json'), 'sessions storage must survive')

  // Cache categories and age-gated temporary files.
  await put(join(DSH_HOME, 'cache', 'attachments', 'request-images', 'one.bin'), Buffer.alloc(4096))
  await put(join(DSH_HOME, 'storages', 'session_projcache', 'a.json'), 'projection')
  await put(join(DSH_HOME, 'tmp', 'old.txt'), 'old temp', true)
  await put(join(DSH_HOME, 'tmp', 'new.txt'), 'new temp')
  await put(join(DSH_HOME, 'logs', 'old.log'), 'old log', true)
  await put(join(DSH_HOME, 'logs', 'new.log'), 'new log')
  await put(join(DSH_HOME, 'profiles', 'web', '.plugin-manager', 'logs', 'old.log'), 'old plugin log', true)
  await put(join(DSH_HOME, 'profiles', 'web', '.plugin-manager', 'logs', 'new.log'), 'new plugin log')

  await put(join(HOME, '.cache', 'pnpm', 'file.bin'), Buffer.alloc(2048))
  await put(join(HOME, '.npm', '_npx', 'tool.bin'), Buffer.alloc(1024))

  // A symlinked target must be refused and must not touch the link destination.
  await put(join(OUTSIDE, 'precious.txt'), 'do not delete')
  if (symlinkTestable) {
    await mkdir(join(HOME, '.cache'), { recursive: true })
    await symlink(OUTSIDE, join(HOME, '.cache', 'uv'))
  }

  const routes = new Map()
  const fakeChild = {
    effect(fn) {
      fn()
    },
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route)
          return () => {}
        },
      },
    },
  }
  apply({
    inject(deps, callback) {
      assert.deepEqual(deps, ['connection'])
      callback(fakeChild)
    },
  })

  async function post(path, body) {
    const route = routes.get(`/api/storage-cleaner/${path}`)
    assert.ok(route, `missing route ${path}`)
    const response = await route.fetch(
      new Request(`http://127.0.0.1/api/storage-cleaner/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
    return { status: response.status, body: await response.json() }
  }

  const scan = await post('scan', {})
  assert.equal(scan.status, 200)
  assert.equal(scan.body.ok, true)
  assert.ok(scan.body.value.disk, 'disk usage should be available')
  const byId = new Map(scan.body.value.categories.map((category) => [category.id, category]))
  assert.equal(scan.body.value.categories.length, 28)
  assert.equal(byId.get('dsh-request-cache').bytes, 4096)
  assert.equal(byId.get('dsh-request-cache').defaultSelected, true)
  assert.equal(byId.get('dsh-temp').ageDays, 7)
  assert.equal(byId.get('dsh-temp').bytes, 8) // 'old temp', new.txt excluded
  assert.equal(byId.get('dsh-temp').files, 1)
  assert.equal(byId.get('dsh-logs').bytes, 21) // old.log + profile old.log
  assert.equal(byId.get('dsh-logs').files, 2)
  assert.equal(byId.get('pnpm-store').exists, false)
  assert.equal(byId.get('playwright').defaultSelected, false)
  assert.equal(byId.get('dsh-trash').risk, 'danger')
  if (symlinkTestable) {
    assert.match(byId.get('uv-cache').error, /symbolic link/i)
    assert.equal(byId.get('uv-cache').exists, true)
    assert.equal(byId.get('uv-cache').bytes, 0)
  }

  // Validation errors.
  let bad = await post('clear', { ids: [] })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'bad-request')
  bad = await post('clear', { ids: ['not-a-category'] })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'unknown-category')
  bad = await post('clear', { ids: ['dsh-temp', 'dsh-temp'] })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'bad-request')

  // Malformed JSON is a client error, not a server error.
  const clearRoute = routes.get('/api/storage-cleaner/clear')
  const malformed = await clearRoute.fetch(
    new Request('http://127.0.0.1/api/storage-cleaner/clear', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    }),
  )
  assert.equal(malformed.status, 400)
  assert.equal((await malformed.json()).error.code, 'bad-request')

  // Safe cache clear removes contents but keeps the directory.
  const clearCache = await post('clear', { ids: ['dsh-request-cache'] })
  assert.equal(clearCache.status, 200)
  assert.equal(clearCache.body.value.results[0].id, 'dsh-request-cache')
  assert.equal(clearCache.body.value.results[0].ok, true)
  assert.equal(clearCache.body.value.results[0].dryRun, false)
  await assert.rejects(lstat(join(DSH_HOME, 'cache', 'attachments', 'request-images', 'one.bin')), /ENOENT/)
  assert.equal((await stat(join(DSH_HOME, 'cache'))).isDirectory(), true)

  // Age-gated clear removes only old files and keeps recent files.
  const clearTemp = await post('clear', { ids: ['dsh-temp'] })
  assert.equal(clearTemp.status, 200)
  await assert.rejects(lstat(join(DSH_HOME, 'tmp', 'old.txt')), /ENOENT/)
  assert.equal(await readFile(join(DSH_HOME, 'tmp', 'new.txt'), 'utf8'), 'new temp')
  const clearLogs = await post('clear', { ids: ['dsh-logs'] })
  assert.equal(clearLogs.status, 200)
  await assert.rejects(lstat(join(DSH_HOME, 'logs', 'old.log')), /ENOENT/)
  await assert.rejects(
    lstat(join(DSH_HOME, 'profiles', 'web', '.plugin-manager', 'logs', 'old.log')),
    /ENOENT/,
  )
  assert.equal(await readFile(join(DSH_HOME, 'logs', 'new.log'), 'utf8'), 'new log')

  if (symlinkTestable) {
    // A symlinked category is refused, and its destination survives.
    const clearUv = await post('clear', { ids: ['uv-cache'] })
    assert.equal(clearUv.status, 200)
    assert.equal(clearUv.body.value.results[0].ok, false)
    assert.match(clearUv.body.value.results[0].error, /symbolic link/i)
    assert.equal(await readFile(join(OUTSIDE, 'precious.txt'), 'utf8'), 'do not delete')
  }


  // Dry-run reports what would be freed without deleting anything.
  await put(join(DSH_HOME, 'cache', 'attachments', 'request-images', 'dry.bin'), Buffer.alloc(1024))
  const dry = await post('clear', { ids: ['dsh-request-cache'], dryRun: true })
  assert.equal(dry.status, 200)
  assert.equal(dry.body.value.results[0].dryRun, true)
  assert.equal(dry.body.value.results[0].reclaimed, 1024)
  assert.equal((await lstat(join(DSH_HOME, 'cache', 'attachments', 'request-images', 'dry.bin'))).size, 1024)

  // Settings validate input and persist.
  const settingsDefault = await post('settings', {})
  assert.equal(settingsDefault.body.value.settings.ageDays, 7)
  assert.equal(settingsDefault.body.value.settings.trashCaution, true)
  const settingsBad = await post('settings', { settings: { ageDays: 0 } })
  assert.equal(settingsBad.status, 400)
  assert.equal(settingsBad.body.error.code, 'bad-request')
  const settingsSaved = await post('settings', { settings: { ageDays: 5, trashRetentionDays: 10 } })
  assert.equal(settingsSaved.body.value.settings.ageDays, 5)
  assert.equal(settingsSaved.body.value.settings.trashRetentionDays, 10)

  // Caution items move to the recycle bin, can be restored, and conflicts are kept.
  await put(join(HOME, '.cache', 'ms-playwright', 'browser.bin'), Buffer.alloc(2048))
  const trashClear = await post('clear', { ids: ['playwright'] })
  const trashResult = trashClear.body.value.results[0]
  assert.equal(trashResult.ok, true)
  assert.ok(trashResult.trashId)
  assert.equal(trashResult.moved, 2048)
  await assert.rejects(lstat(join(HOME, '.cache', 'ms-playwright', 'browser.bin')), /ENOENT/)
  const trashList = await post('trash', { action: 'list' })
  assert.equal(trashList.body.value.entries.length, 1)
  assert.equal(trashList.body.value.entries[0].id, trashResult.trashId)
  assert.equal(trashList.body.value.entries[0].bytes, 2048)
  await put(join(HOME, '.cache', 'ms-playwright', 'browser.bin'), 'conflict')
  const restoreConflict = await post('trash', { action: 'restore', entryId: trashResult.trashId })
  assert.equal(restoreConflict.body.value.restored.length, 0)
  assert.equal(restoreConflict.body.value.failed.length, 1)
  assert.equal(restoreConflict.body.value.entries.length, 1)
  assert.equal(await readFile(join(HOME, '.cache', 'ms-playwright', 'browser.bin'), 'utf8'), 'conflict')
  await rm(join(HOME, '.cache', 'ms-playwright', 'browser.bin'))
  const restored = await post('trash', { action: 'restore', entryId: trashResult.trashId })
  assert.equal(restored.body.value.restored.length, 1)
  assert.equal(restored.body.value.entries.length, 0)
  assert.equal((await lstat(join(HOME, '.cache', 'ms-playwright', 'browser.bin'))).size, 2048)

  // Emptying the recycle bin removes moved entries.
  await put(join(HOME, '.cache', 'ms-playwright', 'browser2.bin'), Buffer.alloc(512))
  const trashClear2 = await post('clear', { ids: ['playwright'] })
  const empty = await post('trash', { action: 'empty', entryId: trashClear2.body.value.results[0].trashId })
  assert.equal(empty.body.value.removed, 1)
  assert.equal(empty.body.value.entries.length, 0)

  // History records manual runs, can be listed, and can be cleared without losing stats.
  const history = await post('history', { action: 'list' })
  assert.ok(history.body.value.entries.length > 0)
  assert.ok(history.body.value.stats.runs > 0)
  const historyCleared = await post('history', { action: 'clear' })
  assert.equal(historyCleared.body.value.entries.length, 0)
  assert.equal(historyCleared.body.value.stats.runs, history.body.value.stats.runs)

  // Critical DSH data is untouched.
  assert.equal(await readFile(join(DSH_HOME, 'sessions', 'session.jsonl'), 'utf8'), 'sessions must survive')
  assert.equal(await readFile(join(DSH_HOME, 'attachments', 'a.bin'), 'utf8'), 'attachments must survive')
  assert.equal(
    await readFile(join(DSH_HOME, 'storages', 'sessions', 'x.json'), 'utf8'),
    'sessions storage must survive',
  )


  // Automatic cleanup stays inert until enabled.
  const autoDisabled = await runAutoCleanCheck()
  assert.equal(autoDisabled, null)
  const autoSettings = await post('settings', {
    settings: {
      autoClean: { enabled: true, thresholdPercent: 0, intervalMinutes: 5, minCategoryMB: 0 },
    },
  })
  assert.equal(autoSettings.status, 200)
  const autoRun = await runAutoCleanCheck(Date.now())
  assert.ok(autoRun && Array.isArray(autoRun.results))
  const autoHistory = await post('history', { action: 'list' })
  assert.equal(autoHistory.body.value.entries[0].trigger, 'auto')

  console.log(
    'host tests passed; categories:',
    scan.body.value.categories.length,
    'disk:',
    scan.body.value.disk,
  )
} finally {
  await rm(base, { recursive: true, force: true })
  console.log('host test workspace removed:', base)
}
