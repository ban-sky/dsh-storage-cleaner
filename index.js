/**
 * Host half of `dsh-storage-cleaner`.
 *
 * Exposes authenticated routes for the Settings page:
 *
 * - `POST /api/storage-cleaner/scan`     → measured, selectable categories.
 * - `POST /api/storage-cleaner/clear`    → clear requested categories (or dry-run).
 * - `POST /api/storage-cleaner/settings` → read/update cleanup settings.
 * - `POST /api/storage-cleaner/trash`    → list/restore/empty the recycle bin.
 * - `POST /api/storage-cleaner/history`  → history entries and lifetime stats.
 *
 * Only a fixed allow-list of regenerable caches and old temporary files is
 * touched. Session logs, attachments, credentials, profiles and projects are
 * never candidates. Every target is checked to be inside either `DSH_HOME` or
 * the user's home directory, and symbolic links are never followed.
 *
 * Paths are resolved for Windows, macOS and Linux using each tool's documented
 * default cache location, with the usual environment-variable overrides.
 *
 * @module dsh-storage-cleaner
 */

import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, rmdir, statfs, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import pathModule from 'node:path'

const { join, posix, win32 } = pathModule

const ROUTE_PREFIX = '/api/storage-cleaner'
const SCAN_PATH = `${ROUTE_PREFIX}/scan`
const CLEAR_PATH = `${ROUTE_PREFIX}/clear`
const SETTINGS_PATH = `${ROUTE_PREFIX}/settings`
const TRASH_PATH = `${ROUTE_PREFIX}/trash`
const HISTORY_PATH = `${ROUTE_PREFIX}/history`

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_AGE_DAYS = 7
const SCAN_CONCURRENCY = 4
const MAX_ERRORS_PER_CATEGORY = 3
const MAX_SKIPPED_SAMPLES = 8
const MAX_CLEAR_IDS = 64
const MAX_EXCLUDE_PATHS = 100
const MAX_EXCLUDE_LENGTH = 1024
const LOCK_RETRY_DELAY_MS = 50
const AUTO_CHECK_INTERVAL_MS = 60_000
const LOCK_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE'])

const STORE_DIR_NAME = 'storage-cleaner'

/**
 * Register the Host side of the plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
export function apply(ctx) {
  ctx.inject(['connection'], (child) => {
    child.effect(
      () =>
        child.connection.fetch.register({
          path: SCAN_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => handleScan(request),
        }),
      'storage-cleaner: scan route',
    )
    child.effect(
      () =>
        child.connection.fetch.register({
          path: CLEAR_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => handleClear(request),
        }),
      'storage-cleaner: clear route',
    )
    child.effect(
      () =>
        child.connection.fetch.register({
          path: SETTINGS_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => handleSettings(request),
        }),
      'storage-cleaner: settings route',
    )
    child.effect(
      () =>
        child.connection.fetch.register({
          path: TRASH_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => handleTrash(request),
        }),
      'storage-cleaner: trash route',
    )
    child.effect(
      () =>
        child.connection.fetch.register({
          path: HISTORY_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => handleHistory(request),
        }),
      'storage-cleaner: history route',
    )
    child.effect(() => startAutoCleaner(), 'storage-cleaner: auto cleanup')
  })
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleScan(request) {
  try {
    const roots = resolveRoots()
    const settings = await loadSettings(roots)
    const value = await scanStorage({ signal: request.signal, settings, roots })
    return jsonResponse(200, { ok: true, value })
  } catch (error) {
    if (isAbort(error)) return jsonResponse(499, failure('aborted', 'scan cancelled'))
    return jsonResponse(500, failure('scan-failed', describeError(error)))
  }
}

async function handleClear(request) {
  try {
    const payload = await parseJsonBody(request)
    const ids = payload && typeof payload === 'object' ? payload.ids : undefined
    const dryRun = payload && typeof payload === 'object' ? payload.dryRun : undefined
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_CLEAR_IDS ||
      ids.some((id) => typeof id !== 'string' || id.length === 0) ||
      new Set(ids).size !== ids.length
    ) {
      return jsonResponse(
        400,
        failure('bad-request', 'ids must be a non-empty array of unique category ids'),
      )
    }
    if (dryRun !== undefined && typeof dryRun !== 'boolean') {
      return jsonResponse(400, failure('bad-request', 'dryRun must be a boolean'))
    }
    const roots = resolveRoots()
    const settings = await loadSettings(roots)
    const defs = definitions(roots, settings)
    const known = new Map(defs.map((def) => [def.id, def]))
    const unknown = ids.filter((id) => !known.has(id))
    if (unknown.length > 0) {
      return jsonResponse(400, failure('unknown-category', `unknown category: ${unknown.join(', ')}`))
    }
    const value = await clearCategories(ids, known, {
      signal: request.signal,
      settings,
      roots,
      dryRun: dryRun === true,
      trigger: 'manual',
    })
    return jsonResponse(200, { ok: true, value })
  } catch (error) {
    if (isAbort(error)) return jsonResponse(499, failure('aborted', 'clear cancelled'))
    if (error?.code === 'bad-request') {
      return jsonResponse(400, failure('bad-request', describeError(error)))
    }
    return jsonResponse(500, failure('clear-failed', describeError(error)))
  }
}

async function handleSettings(request) {
  try {
    const payload = await parseJsonBody(request)
    const roots = resolveRoots()
    const current = await loadSettings(roots)
    if (payload && typeof payload === 'object' && Object.prototype.hasOwnProperty.call(payload, 'settings')) {
      const settings = mergeSettings(payload.settings, current, roots, true)
      await saveSettings(settings, roots)
      return jsonResponse(200, { ok: true, value: { settings } })
    }
    return jsonResponse(200, { ok: true, value: { settings: current } })
  } catch (error) {
    if (error?.code === 'bad-request') {
      return jsonResponse(400, failure('bad-request', describeError(error)))
    }
    return jsonResponse(500, failure('settings-failed', describeError(error)))
  }
}

async function handleTrash(request) {
  try {
    const payload = await parseJsonBody(request)
    const action = payload && typeof payload.action === 'string' ? payload.action : 'list'
    const entryId = payload && typeof payload.entryId === 'string' ? payload.entryId : undefined
    const roots = resolveRoots()
    const settings = await loadSettings(roots)
    if (action === 'list') {
      const entries = await listTrash(roots, settings, request.signal)
      return jsonResponse(200, { ok: true, value: { entries } })
    }
    if (action === 'restore') {
      if (!isSafeEntryId(entryId)) {
        return jsonResponse(400, failure('bad-request', 'entryId is required'))
      }
      const value = await restoreTrash(entryId, roots, settings, request.signal)
      return jsonResponse(200, { ok: true, value })
    }
    if (action === 'empty') {
      if (entryId !== undefined && !isSafeEntryId(entryId)) {
        return jsonResponse(400, failure('bad-request', 'invalid entryId'))
      }
      const value = await emptyTrash(roots, settings, entryId, request.signal)
      return jsonResponse(200, { ok: true, value })
    }
    return jsonResponse(400, failure('bad-request', `unknown trash action: ${action}`))
  } catch (error) {
    if (isAbort(error)) return jsonResponse(499, failure('aborted', 'trash operation cancelled'))
    if (error?.code === 'bad-request') {
      return jsonResponse(400, failure('bad-request', describeError(error)))
    }
    return jsonResponse(500, failure('trash-failed', describeError(error)))
  }
}

async function handleHistory(request) {
  try {
    const payload = await parseJsonBody(request)
    const action = payload && typeof payload.action === 'string' ? payload.action : 'list'
    const roots = resolveRoots()
    if (action === 'list') {
      const history = await loadHistory(roots)
      return jsonResponse(200, {
        ok: true,
        value: { entries: history.entries, stats: history.stats },
      })
    }
    if (action === 'clear') {
      const history = await loadHistory(roots)
      history.entries = []
      await writeJsonFile(historyFile(roots), history)
      return jsonResponse(200, {
        ok: true,
        value: { entries: [], stats: history.stats },
      })
    }
    return jsonResponse(400, failure('bad-request', `unknown history action: ${action}`))
  } catch (error) {
    if (error?.code === 'bad-request') {
      return jsonResponse(400, failure('bad-request', describeError(error)))
    }
    return jsonResponse(500, failure('history-failed', describeError(error)))
  }
}

async function parseJsonBody(request) {
  let payload
  try {
    payload = await request.json()
  } catch {
    throw requestError('bad-request', 'request body is not JSON')
  }
  return payload
}

// ---------------------------------------------------------------------------
// Platform-aware roots and env helpers
// ---------------------------------------------------------------------------

function readEnv(env, name, platform) {
  if (!env) return undefined
  if (env[name] !== undefined) return env[name]
  if (platform !== 'win32') return undefined
  const target = name.toLowerCase()
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === target) return env[key]
  }
  return undefined
}

function expandHomeValue(value, home, pathApi) {
  if (value === '~') return home
  if (value.startsWith('~/') || value.startsWith('~\\')) return pathApi.join(home, value.slice(2))
  return value
}

function resolveConfiguredPath(value, home, pathApi) {
  const expanded = expandHomeValue(value, home, pathApi)
  return pathApi.isAbsolute(expanded) ? pathApi.normalize(expanded) : pathApi.resolve(expanded)
}

function resolveUserPath(value, roots) {
  const expanded = expandHomeValue(value, roots.home, roots.path)
  return roots.path.isAbsolute(expanded)
    ? roots.path.normalize(expanded)
    : roots.path.normalize(roots.path.join(roots.home, expanded))
}

/**
 * Resolve the paths inspected by the plugin.
 *
 * `options` is only used by tests; real requests use the current process.
 * @param {{ env?: Record<string,string|undefined>, platform?: string, home?: string }} [options]
 */
export function resolveRoots(options = {}) {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const pathApi = platform === 'win32' ? win32 : posix
  const configured = readEnv(env, 'DSH_HOME', platform)?.trim()
  const dshHome = configured ? resolveConfiguredPath(configured, home, pathApi) : pathApi.join(home, '.dsh')
  return { home, dshHome, platform, env, path: pathApi }
}

function rawEnv(roots, name) {
  return readEnv(roots.env, name, roots.platform)?.trim() ?? ''
}

function envPath(roots, name) {
  const raw = rawEnv(roots, name)
  return raw ? resolveConfiguredPath(raw, roots.home, roots.path) : null
}

function platformBases(roots) {
  const { platform, home, path: pathApi } = roots
  const localAppData = envPath(roots, 'LOCALAPPDATA') ?? pathApi.join(home, 'AppData', 'Local')
  const roamingAppData = envPath(roots, 'APPDATA') ?? pathApi.join(home, 'AppData', 'Roaming')
  const xdgCache = envPath(roots, 'XDG_CACHE_HOME')
  const xdgConfig = envPath(roots, 'XDG_CONFIG_HOME')
  const cache =
    platform === 'win32'
      ? localAppData
      : platform === 'darwin'
        ? pathApi.join(home, 'Library', 'Caches')
        : (xdgCache ?? pathApi.join(home, '.cache'))
  const config =
    platform === 'win32'
      ? roamingAppData
      : platform === 'darwin'
        ? pathApi.join(home, 'Library', 'Application Support')
        : (xdgConfig ?? pathApi.join(home, '.config'))
  return { localAppData, roamingAppData, xdgCache, xdgConfig, cache, config }
}

// ---------------------------------------------------------------------------
// Settings, state, history and trash paths
// ---------------------------------------------------------------------------

function defaultSettings() {
  return {
    version: 1,
    excludePaths: [],
    ageDays: DEFAULT_AGE_DAYS,
    trashRetentionDays: 14,
    historyLimit: 50,
    lockRetries: 3,
    trashCaution: true,
    autoClean: {
      enabled: false,
      thresholdPercent: 85,
      intervalMinutes: 360,
      minCategoryMB: 10,
    },
  }
}

function storeDir(roots) {
  return join(roots.dshHome, STORE_DIR_NAME)
}

function settingsFile(roots) {
  return join(storeDir(roots), 'settings.json')
}

function stateFile(roots) {
  return join(storeDir(roots), 'state.json')
}

function historyFile(roots) {
  return join(storeDir(roots), 'history.json')
}

function trashDir(roots) {
  return join(storeDir(roots), 'trash')
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isIntegerInRange(value, min, max) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isFiniteInRange(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function badRequest(message) {
  return requestError('bad-request', message)
}

function mergeSettings(input, base, roots, strict) {
  const fail = (message) => {
    if (strict) throw badRequest(message)
  }
  if (!isPlainObject(input)) {
    fail('settings must be an object')
    return { ...base, excludePaths: [...base.excludePaths], autoClean: { ...base.autoClean } }
  }
  const next = { ...base, excludePaths: [...base.excludePaths], autoClean: { ...base.autoClean } }

  if (Object.prototype.hasOwnProperty.call(input, 'excludePaths')) {
    if (!Array.isArray(input.excludePaths)) {
      fail('excludePaths must be an array of strings')
    } else {
      const list = []
      for (const raw of input.excludePaths) {
        if (typeof raw !== 'string') {
          fail('excludePaths must be an array of strings')
          continue
        }
        const value = raw.trim()
        if (!value) continue
        if (value.length > MAX_EXCLUDE_LENGTH) {
          fail(`exclude path is longer than ${MAX_EXCLUDE_LENGTH} characters`)
          continue
        }
        const resolved = resolveUserPath(value, roots)
        if (!list.includes(resolved)) list.push(resolved)
      }
      if (list.length > MAX_EXCLUDE_PATHS) fail(`at most ${MAX_EXCLUDE_PATHS} excluded paths are allowed`)
      next.excludePaths = list.slice(0, MAX_EXCLUDE_PATHS)
    }
  }

  const integerField = (key, min, max) => {
    if (!Object.prototype.hasOwnProperty.call(input, key)) return
    if (!isIntegerInRange(input[key], min, max)) {
      fail(`${key} must be an integer between ${min} and ${max}`)
      return
    }
    next[key] = input[key]
  }
  integerField('ageDays', 1, 3650)
  integerField('trashRetentionDays', 1, 365)
  integerField('historyLimit', 5, 500)
  integerField('lockRetries', 0, 10)

  if (Object.prototype.hasOwnProperty.call(input, 'trashCaution')) {
    if (typeof input.trashCaution !== 'boolean') fail('trashCaution must be a boolean')
    else next.trashCaution = input.trashCaution
  }

  if (Object.prototype.hasOwnProperty.call(input, 'autoClean')) {
    if (!isPlainObject(input.autoClean)) {
      fail('autoClean must be an object')
    } else {
      const auto = input.autoClean
      if (Object.prototype.hasOwnProperty.call(auto, 'enabled')) {
        if (typeof auto.enabled !== 'boolean') fail('autoClean.enabled must be a boolean')
        else next.autoClean.enabled = auto.enabled
      }
      if (Object.prototype.hasOwnProperty.call(auto, 'thresholdPercent')) {
        if (!isFiniteInRange(auto.thresholdPercent, 0, 100)) {
          fail('autoClean.thresholdPercent must be between 0 and 100')
        } else next.autoClean.thresholdPercent = auto.thresholdPercent
      }
      if (Object.prototype.hasOwnProperty.call(auto, 'intervalMinutes')) {
        if (!isIntegerInRange(auto.intervalMinutes, 5, 10080)) {
          fail('autoClean.intervalMinutes must be an integer between 5 and 10080')
        } else next.autoClean.intervalMinutes = auto.intervalMinutes
      }
      if (Object.prototype.hasOwnProperty.call(auto, 'minCategoryMB')) {
        if (!isFiniteInRange(auto.minCategoryMB, 0, 1048576)) {
          fail('autoClean.minCategoryMB must be between 0 and 1048576')
        } else next.autoClean.minCategoryMB = auto.minCategoryMB
      }
    }
  }
  return next
}

export async function loadSettings(roots = resolveRoots()) {
  const stored = await readJsonFile(settingsFile(roots), null)
  if (!stored) return defaultSettings()
  return mergeSettings(stored, defaultSettings(), roots, false)
}

export async function saveSettings(settings, roots = resolveRoots()) {
  await writeJsonFile(settingsFile(roots), settings)
}

async function readJsonFile(file, fallback) {
  try {
    const text = await readFile(file, 'utf8')
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

async function writeJsonFile(file, value) {
  await mkdir(pathModule.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, file)
  } catch (error) {
    try {
      await rm(temporary, { force: true })
    } catch {
      // Ignore temporary cleanup errors.
    }
    throw error
  }
}

async function loadAutoState(roots) {
  const stored = await readJsonFile(stateFile(roots), null)
  return {
    version: 1,
    lastCheckAt: isFiniteInRange(stored?.lastCheckAt, 0, Number.MAX_SAFE_INTEGER) ? stored.lastCheckAt : 0,
  }
}

async function saveAutoState(state, roots) {
  await writeJsonFile(stateFile(roots), state)
}

function defaultHistory() {
  return {
    version: 1,
    stats: { runs: 0, totalReclaimed: 0, totalMoved: 0, lastRunAt: null },
    entries: [],
  }
}

async function loadHistory(roots) {
  const stored = await readJsonFile(historyFile(roots), null)
  if (!isPlainObject(stored)) return defaultHistory()
  const stats = isPlainObject(stored.stats) ? stored.stats : {}
  return {
    version: 1,
    stats: {
      runs: Number.isFinite(stats.runs) ? Math.max(0, stats.runs) : 0,
      totalReclaimed: Number.isFinite(stats.totalReclaimed) ? Math.max(0, stats.totalReclaimed) : 0,
      totalMoved: Number.isFinite(stats.totalMoved) ? Math.max(0, stats.totalMoved) : 0,
      lastRunAt: typeof stats.lastRunAt === 'string' ? stats.lastRunAt : null,
    },
    entries: Array.isArray(stored.entries) ? stored.entries.slice(0, 500) : [],
  }
}

async function appendHistory(record, roots, settings) {
  const history = await loadHistory(roots)
  const saved = {
    id: randomUUID(),
    at: new Date().toISOString(),
    trigger: record.trigger,
    reclaimed: Math.max(0, record.reclaimed),
    moved: Math.max(0, record.moved),
    skipped: Math.max(0, record.skipped),
    results: record.results,
  }
  history.stats.runs += 1
  history.stats.totalReclaimed += saved.reclaimed
  history.stats.totalMoved += saved.moved
  history.stats.lastRunAt = saved.at
  history.entries.unshift(saved)
  history.entries = history.entries.slice(0, settings.historyLimit)
  try {
    await writeJsonFile(historyFile(roots), history)
  } catch {
    // History is best-effort; cleanup results are still returned.
  }
  return saved
}

// ---------------------------------------------------------------------------
// Category definitions
// ---------------------------------------------------------------------------

/**
 * A category is a fixed, named cleanup target. `targets` is either an array of
 * target descriptors or a function returning one (used when profile folders
 * have to be discovered at request time).
 *
 * @param {ReturnType<typeof resolveRoots>} roots
 * @param {{ ageDays?: number }} [settings]
 */
export function definitions(roots, settings = {}) {
  const { path: pathApi, home, platform } = roots
  const bases = platformBases(roots)
  const xdgCache = envPath(roots, 'XDG_CACHE_HOME')
  const xdgData = envPath(roots, 'XDG_DATA_HOME')
  const xdgState = envPath(roots, 'XDG_STATE_HOME')
  const localAppData = bases.localAppData
  const ageDays = isIntegerInRange(settings.ageDays, 1, 3650) ? settings.ageDays : DEFAULT_AGE_DAYS

  const target = (root, mode, ...segments) => ({
    root,
    mode,
    path: pathApi.join(roots[root], ...segments),
  })
  const targetAt = (root, mode, absolutePath) => ({ root, mode, path: absolutePath })
  const all = (root, ...segments) => target(root, { kind: 'all' }, ...segments)
  const old = (root, ...segments) => target(root, { kind: 'age', days: ageDays }, ...segments)
  const allAt = (root, absolutePath) => targetAt(root, { kind: 'all' }, absolutePath)
  const def = (id, group, risk, defaultSelected, targets) => ({
    id,
    group,
    risk,
    defaultSelected,
    targets,
  })

  const profileLogTargets = async () => {
    const found = []
    let entries
    try {
      entries = await readdir(pathApi.join(roots.dshHome, 'profiles'), { withFileTypes: true })
    } catch (error) {
      if (error.code === 'ENOENT') return found
      throw error
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue
      found.push(old('dshHome', 'profiles', entry.name, '.plugin-manager', 'logs'))
    }
    return found
  }

  // pnpm: https://pnpm.io/settings#storedircacheDir
  const pnpmHome = envPath(roots, 'PNPM_HOME')
  const pnpmStore = pnpmHome
    ? pathApi.join(pnpmHome, 'store')
    : xdgData
      ? pathApi.join(xdgData, 'pnpm', 'store')
      : platform === 'win32'
        ? pathApi.join(localAppData, 'pnpm', 'store')
        : platform === 'darwin'
          ? pathApi.join(home, 'Library', 'pnpm', 'store')
          : pathApi.join(home, '.local', 'share', 'pnpm', 'store')
  const pnpmCache = xdgCache
    ? pathApi.join(xdgCache, 'pnpm')
    : platform === 'win32'
      ? pathApi.join(localAppData, 'pnpm-cache')
      : platform === 'darwin'
        ? pathApi.join(home, 'Library', 'Caches', 'pnpm')
        : pathApi.join(home, '.cache', 'pnpm')

  // npm: https://docs.npmjs.com/cli/configuring-npm/folders#cache
  const npmCache =
    envPath(roots, 'npm_config_cache') ??
    envPath(roots, 'NPM_CONFIG_CACHE') ??
    (platform === 'win32'
      ? pathApi.join(localAppData, 'npm-cache')
      : pathApi.join(home, '.npm'))

  // uv: https://docs.astral.sh/uv/reference/environment/#uv_cache_dir
  const uvCache =
    envPath(roots, 'UV_CACHE_DIR') ??
    (xdgCache
      ? pathApi.join(xdgCache, 'uv')
      : platform === 'win32'
        ? pathApi.join(localAppData, 'uv', 'cache')
        : platform === 'darwin'
          ? pathApi.join(home, 'Library', 'Caches', 'uv')
          : pathApi.join(home, '.cache', 'uv'))

  // Dart / Flutter pub: https://dart.dev/tools/pub/environment-variables
  const pubCache =
    envPath(roots, 'PUB_CACHE') ??
    (platform === 'win32'
      ? pathApi.join(localAppData, 'Pub', 'Cache')
      : pathApi.join(home, '.pub-cache'))

  // NuGet: https://learn.microsoft.com/nuget/consume-packages/managing-the-nuget-cache
  const nugetPackages = envPath(roots, 'NUGET_PACKAGES') ?? pathApi.join(home, '.nuget', 'packages')
  const nugetHttp =
    envPath(roots, 'NUGET_HTTP_CACHE_PATH') ??
    (platform === 'win32'
      ? pathApi.join(localAppData, 'NuGet', 'v3-cache')
      : pathApi.join(home, '.local', 'share', 'NuGet', 'v3-cache'))

  // Zig: https://ziglang.org/documentation/master/#Global-Cache-Directory
  const zigCache =
    envPath(roots, 'ZIG_GLOBAL_CACHE_DIR') ??
    (xdgCache
      ? pathApi.join(xdgCache, 'zig')
      : platform === 'win32'
        ? pathApi.join(localAppData, 'zig')
        : platform === 'darwin'
          ? pathApi.join(home, 'Library', 'Caches', 'zig')
          : pathApi.join(home, '.cache', 'zig'))

  // node-gyp uses env-paths: Unix XDG cache, macOS ~/Library/Caches, Windows LocalAppData\...\Cache.
  const nodeGyp =
    envPath(roots, 'npm_config_devdir') ??
    envPath(roots, 'NPM_CONFIG_DEVDIR') ??
    envPath(roots, 'npm_package_config_node_gyp_devdir') ??
    (xdgCache
      ? pathApi.join(xdgCache, 'node-gyp')
      : platform === 'win32'
        ? pathApi.join(localAppData, 'node-gyp', 'Cache')
        : platform === 'darwin'
          ? pathApi.join(home, 'Library', 'Caches', 'node-gyp')
          : pathApi.join(home, '.cache', 'node-gyp'))

  // Playwright: https://playwright.dev/docs/browsers#managing-browser-binaries
  const playwrightRaw = rawEnv(roots, 'PLAYWRIGHT_BROWSERS_PATH')
  const playwrightTargets =
    playwrightRaw === '0'
      ? []
      : [
          allAt(
            'home',
            playwrightRaw
              ? resolveConfiguredPath(playwrightRaw, home, pathApi)
              : xdgCache
                ? pathApi.join(xdgCache, 'ms-playwright')
                : platform === 'win32'
                  ? pathApi.join(localAppData, 'ms-playwright')
                  : platform === 'darwin'
                    ? pathApi.join(home, 'Library', 'Caches', 'ms-playwright')
                    : pathApi.join(home, '.cache', 'ms-playwright'),
          ),
        ]

  // billion-context keeps its state under XDG_STATE_HOME / ~/.local/state.
  const billionLog = pathApi.join(
    xdgState ?? pathApi.join(home, '.local', 'state'),
    'billion-context',
    'bili.log.archive',
  )

  // Bun: https://bun.sh/docs/install/cache
  const bunCache =
    envPath(roots, 'BUN_INSTALL_CACHE_DIR') ??
    pathApi.join(home, '.bun', 'install', 'cache')

  // Yarn classic: https://classic.yarnpkg.com/lang/en/docs/cli/cache/
  const yarnCache =
    envPath(roots, 'YARN_CACHE_FOLDER') ??
    (platform === 'win32'
      ? pathApi.join(localAppData, 'Yarn', 'Cache')
      : platform === 'darwin'
        ? pathApi.join(home, 'Library', 'Caches', 'Yarn')
        : (xdgCache ? pathApi.join(xdgCache, 'yarn') : pathApi.join(home, '.cache', 'yarn')))

  // Cargo: https://doc.rust-lang.org/cargo/guide/cargo-home.html
  const cargoHome = envPath(roots, 'CARGO_HOME') ?? pathApi.join(home, '.cargo')

  // Gradle: https://docs.gradle.org/current/userguide/directory_layout.html
  const gradleHome = envPath(roots, 'GRADLE_USER_HOME') ?? pathApi.join(home, '.gradle')

  // Maven local repository: https://maven.apache.org/settings.html
  const mavenRepo =
    envPath(roots, 'M2_REPO') ??
    envPath(roots, 'MAVEN_REPO_LOCAL') ??
    pathApi.join(home, '.m2', 'repository')

  // Go: https://go.dev/ref/mod#module-cache and https://pkg.go.dev/cmd/go#hdr-Build_and_test_caching
  const goCacheEnv = envPath(roots, 'GOCACHE')
  const goBuildCache =
    goCacheEnv ??
    (xdgCache
      ? pathApi.join(xdgCache, 'go-build')
      : platform === 'win32'
        ? pathApi.join(localAppData, 'go-build')
        : platform === 'darwin'
          ? pathApi.join(home, 'Library', 'Caches', 'go-build')
          : pathApi.join(home, '.cache', 'go-build'))
  const goPathRaw = rawEnv(roots, 'GOPATH')
  const goPathFirst = goPathRaw
    ? goPathRaw.split(platform === 'win32' ? ';' : ':').map((part) => part.trim()).find(Boolean)
    : ''
  const goModCache =
    envPath(roots, 'GOMODCACHE') ??
    (goPathFirst
      ? pathApi.join(pathApi.resolve(goPathFirst), 'pkg', 'mod')
      : pathApi.join(home, 'go', 'pkg', 'mod'))

  // pip: https://pip.pypa.io/en/stable/topics/caching/#cache-directory
  const pipCache =
    envPath(roots, 'PIP_CACHE_DIR') ??
    (platform === 'win32'
      ? pathApi.join(localAppData, 'pip', 'Cache')
      : pathApi.join(bases.cache, 'pip'))

  // Conda / Mamba: https://docs.conda.io/projects/conda/en/latest/user-guide/configuration/settings.html
  const condaCandidatePaths = []
  const condaPkgDirs = rawEnv(roots, 'CONDA_PKGS_DIRS')
  if (condaPkgDirs) {
    for (const raw of condaPkgDirs.split(platform === 'win32' ? ';' : ':')) {
      const value = raw.trim()
      if (value) condaCandidatePaths.push(resolveConfiguredPath(value, home, pathApi))
    }
  }
  const condaExe = envPath(roots, 'CONDA_EXE')
  if (condaExe) {
    condaCandidatePaths.push(pathApi.join(pathApi.dirname(pathApi.dirname(condaExe)), 'pkgs'))
  }
  const mambaPrefix = envPath(roots, 'MAMBA_ROOT_PREFIX')
  if (mambaPrefix) condaCandidatePaths.push(pathApi.join(mambaPrefix, 'pkgs'))
  for (const base of ['miniconda3', 'anaconda3', 'miniforge3', 'mambaforge', 'micromamba']) {
    condaCandidatePaths.push(pathApi.join(home, base, 'pkgs'))
  }
  condaCandidatePaths.push(pathApi.join(home, '.conda', 'pkgs'))
  const condaPkgPaths = []
  for (const candidate of condaCandidatePaths) {
    if (!condaPkgPaths.includes(candidate)) condaPkgPaths.push(candidate)
  }
  const condaTargets = condaPkgPaths.map((candidate) => allAt('home', candidate))

  return [
    // DSH caches — rebuildable and safe.
    def('dsh-request-cache', 'dsh', 'safe', true, [all('dshHome', 'cache')]),
    def('dsh-projection-cache', 'dsh', 'safe', true, [all('dshHome', 'storages', 'session_projcache')]),

    // Developer tool caches — rebuildable.
    def('pnpm-store', 'dev', 'safe', true, [allAt('home', pnpmStore)]),
    def('pnpm-cache', 'dev', 'safe', true, [allAt('home', pnpmCache)]),
    def('npm-npx', 'dev', 'safe', true, [allAt('home', pathApi.join(npmCache, '_npx'))]),
    def('npm-cache', 'dev', 'safe', true, [allAt('home', pathApi.join(npmCache, '_cacache'))]),
    def('uv-cache', 'dev', 'safe', true, [allAt('home', uvCache)]),
    def('pub-cache', 'dev', 'safe', true, [allAt('home', pathApi.join(pubCache, 'hosted'))]),
    def('nuget-packages', 'dev', 'safe', true, [allAt('home', nugetPackages)]),
    def('nuget-http', 'dev', 'safe', true, [allAt('home', nugetHttp)]),
    def('zig-cache', 'dev', 'safe', true, [allAt('home', zigCache)]),
    def('node-gyp', 'dev', 'safe', true, [allAt('home', nodeGyp)]),
    def('dart-server', 'dev', 'safe', true, [all('home', '.dartServer')]),
    def('chrome-cache', 'dev', 'safe', true, [
      allAt('home', pathApi.join(bases.cache, 'google-chrome-for-testing-headless')),
    ]),
    def('bun-cache', 'dev', 'safe', true, [allAt('home', bunCache)]),
    def('yarn-cache', 'dev', 'safe', true, [allAt('home', yarnCache)]),
    def('cargo-cache', 'dev', 'safe', true, [
      allAt('home', pathApi.join(cargoHome, 'registry', 'cache')),
      allAt('home', pathApi.join(cargoHome, 'registry', 'src')),
      allAt('home', pathApi.join(cargoHome, 'git', 'db')),
      allAt('home', pathApi.join(cargoHome, 'git', 'checkouts')),
    ]),
    def('gradle-cache', 'dev', 'safe', true, [
      allAt('home', pathApi.join(gradleHome, 'caches')),
      allAt('home', pathApi.join(gradleHome, 'wrapper', 'dists')),
    ]),
    def('go-cache', 'dev', 'safe', true, [allAt('home', goModCache), allAt('home', goBuildCache)]),
    def('pip-cache', 'dev', 'safe', true, [allAt('home', pipCache)]),
    def('conda-cache', 'dev', 'safe', true, condaTargets),

    // Temporary files and old logs.
    def('dsh-temp', 'temp', 'safe', true, [old('dshHome', 'tmp')]),
    def('dsh-logs', 'temp', 'safe', true, async () => [
      old('dshHome', 'logs'),
      ...(await profileLogTargets()),
    ]),
    def('billion-log', 'temp', 'safe', true, [allAt('home', billionLog)]),

    // Higher-risk cleanup: never selected by default.
    def('playwright', 'caution', 'caution', false, playwrightTargets),
    def('chrome-profile', 'caution', 'caution', false, [
      allAt('home', pathApi.join(bases.config, 'google-chrome-for-testing-headless')),
    ]),
    def('maven-repo', 'caution', 'caution', false, [allAt('home', mavenRepo)]),
    def('dsh-trash', 'caution', 'danger', false, [all('dshHome', 'dsh-delete-session-trash')]),
  ]
}

async function targetsOf(def) {
  return typeof def.targets === 'function' ? await def.targets() : def.targets
}

// ---------------------------------------------------------------------------
// Exclusions and safety helpers
// ---------------------------------------------------------------------------

function isSameOrInside(ancestor, candidate, pathApi) {
  const relative = pathApi.relative(pathApi.resolve(ancestor), pathApi.resolve(candidate))
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${pathApi.sep}`) &&
      !pathApi.isAbsolute(relative))
  )
}

function isExcluded(candidate, exclusions, pathApi) {
  if (!Array.isArray(exclusions) || exclusions.length === 0) return false
  return exclusions.some((exclusion) => isSameOrInside(exclusion, candidate, pathApi))
}

function containsExclusion(candidate, exclusions, pathApi) {
  if (!Array.isArray(exclusions) || exclusions.length === 0) return false
  return exclusions.some((exclusion) => isSameOrInside(candidate, exclusion, pathApi))
}

function ensureInsideRoot(pathApi, rootPath, targetPath) {
  const root = pathApi.resolve(rootPath)
  const target = pathApi.resolve(targetPath)
  const rel = pathApi.relative(root, target)
  if (
    target === root ||
    rel === '' ||
    rel === '..' ||
    rel.startsWith(`..${pathApi.sep}`) ||
    pathApi.isAbsolute(rel)
  ) {
    throw requestError(
      'outside-root',
      `refusing to touch a path outside the allowed root: ${targetPath}`,
    )
  }
}

async function ensureRealInsideRoot(roots, rootPath, targetPath, stats) {
  if (stats.isSymbolicLink()) {
    throw requestError('refused', `refusing to follow a symbolic link: ${targetPath}`)
  }
  const rootReal = await realpath(roots.path.resolve(rootPath))
  const targetReal = await realpath(roots.path.resolve(targetPath))
  ensureInsideRoot(roots.path, rootReal, targetReal)
}

function displayPath(path, roots) {
  const pathApi = roots.path
  const candidates = [
    { root: roots.dshHome, label: '$DSH_HOME' },
    { root: roots.home, label: '~' },
  ].sort((left, right) => right.root.length - left.root.length)
  for (const { root, label } of candidates) {
    const rel = pathApi.relative(pathApi.resolve(root), pathApi.resolve(path))
    if (rel === '') return label
    if (rel === '..' || rel.startsWith(`..${pathApi.sep}`) || pathApi.isAbsolute(rel)) continue
    return `${label}/${rel.split(pathApi.sep).join('/')}`
  }
  return path
}

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------

async function scanStorage({ signal, settings, roots }) {
  const defs = definitions(roots, settings)
  const disk = await diskInfo(roots)
  const categories = await mapLimit(defs, SCAN_CONCURRENCY, (def) =>
    scanCategory(def, roots, signal, settings),
  )
  return { categories, disk }
}

async function scanCategory(def, roots, signal, settings) {
  const measured = await measureDefinition(def, roots, signal, settings)
  return {
    id: def.id,
    group: def.group,
    risk: def.risk,
    defaultSelected: def.defaultSelected,
    ageDays: measured.ageDays,
    displayPaths: measured.displayPaths,
    bytes: measured.bytes,
    files: measured.files,
    exists: measured.exists,
    error: measured.errors.length > 0 ? measured.errors.join('\n') : null,
  }
}

async function measureDefinition(def, roots, signal, settings) {
  const result = {
    bytes: 0,
    files: 0,
    exists: false,
    ageDays: null,
    displayPaths: [],
    errors: [],
  }
  let targets
  try {
    targets = await targetsOf(def)
  } catch (error) {
    if (isAbort(error)) throw error
    result.errors.push(describeError(error))
    return result
  }
  for (const target of targets) {
    throwIfAborted(signal)
    const label = displayPath(target.path, roots)
    if (target.mode.kind === 'age') result.ageDays = target.mode.days
    if (isExcluded(target.path, settings.excludePaths, roots.path)) continue
    try {
      const measured = await measureTarget(target, roots, signal, settings.excludePaths)
      if (!measured.exists) continue
      result.exists = true
      if (!result.displayPaths.includes(label)) result.displayPaths.push(label)
      result.bytes += measured.bytes
      result.files += measured.files
    } catch (error) {
      if (isAbort(error)) throw error
      result.exists = true
      if (!result.displayPaths.includes(label)) result.displayPaths.push(label)
      if (result.errors.length < MAX_ERRORS_PER_CATEGORY) {
        result.errors.push(`${label}: ${describeError(error)}`)
      }
    }
  }
  return result
}

async function measureTarget(target, roots, signal, exclusions) {
  throwIfAborted(signal)
  const rootPath = roots[target.root]
  ensureInsideRoot(roots.path, rootPath, target.path)
  if (isExcluded(target.path, exclusions, roots.path)) {
    return { exists: false, bytes: 0, files: 0 }
  }
  let stats
  try {
    stats = await lstat(target.path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return { exists: false, bytes: 0, files: 0 }
    }
    throw error
  }
  await ensureRealInsideRoot(roots, rootPath, target.path, stats)
  const cutoff = target.mode.kind === 'age' ? Date.now() - target.mode.days * DAY_MS : null
  const counted = await measurePath(target.path, cutoff, signal, exclusions, roots.path)
  return { exists: true, ...counted }
}

/**
 * Count file bytes and file count below `path`. Directories are always
 * traversed; in age mode only files (and symlinks) older than `cutoff` count.
 */
async function measurePath(targetPath, cutoff, signal, exclusions, pathApi) {
  throwIfAborted(signal)
  if (isExcluded(targetPath, exclusions, pathApi)) return { bytes: 0, files: 0 }
  let stats
  try {
    stats = await lstat(targetPath)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { bytes: 0, files: 0 }
    throw error
  }
  if (stats.isDirectory()) {
    let bytes = 0
    let files = 0
    const entries = await readdir(targetPath, { withFileTypes: true })
    for (const entry of entries) {
      const counted = await measurePath(join(targetPath, entry.name), cutoff, signal, exclusions, pathApi)
      bytes += counted.bytes
      files += counted.files
    }
    return { bytes, files }
  }
  if (cutoff !== null && stats.mtimeMs >= cutoff) return { bytes: 0, files: 0 }
  return { bytes: stats.size, files: 1 }
}

async function diskInfo(roots) {
  for (const probe of [roots.dshHome, roots.home]) {
    try {
      const stats = await statfs(probe)
      const total = Number(stats.blocks) * Number(stats.bsize)
      const free = Math.max(0, Number(stats.bavail) * Number(stats.bsize))
      if (!Number.isFinite(total) || total <= 0) continue
      return { total, free, used: Math.max(0, total - free) }
    } catch {
      // Try the next root.
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Clear
// ---------------------------------------------------------------------------

function shouldTrashDefinition(def, settings) {
  return settings.trashCaution !== false && def.risk !== 'safe' && def.id !== 'dsh-trash'
}

function makeCleanupContext(roots, settings, signal, report) {
  return {
    roots,
    pathApi: roots.path,
    exclusions: settings.excludePaths,
    retries: settings.lockRetries,
    signal,
    report,
  }
}

function recordSkipped(context, targetPath, error) {
  if (isAbort(error)) throw error
  context.report.skippedCount += 1
  if (context.report.skipped.length < MAX_SKIPPED_SAMPLES) {
    context.report.skipped.push({
      path: displayPath(targetPath, context.roots),
      code: typeof error?.code === 'string' ? error.code : null,
      message: describeError(error),
    })
  }
}

async function retryOperation(operation, signal, retries) {
  let attempt = 0
  for (;;) {
    throwIfAborted(signal)
    try {
      return await operation()
    } catch (error) {
      if (!LOCK_CODES.has(error?.code) || attempt >= retries) throw error
      attempt += 1
      await sleep(LOCK_RETRY_DELAY_MS * attempt, signal)
    }
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function clearCategories(ids, known, options) {
  const { signal, settings, roots, dryRun, trigger } = options
  const results = []
  for (const id of ids) {
    throwIfAborted(signal)
    const def = known.get(id)
    const errors = []
    const report = { skipped: [], skippedCount: 0 }
    let targets = []
    try {
      targets = await targetsOf(def)
    } catch (error) {
      if (isAbort(error)) throw error
      errors.push(describeError(error))
    }
    const useTrash = shouldTrashDefinition(def, settings)
    const before = await measureDefinition(def, roots, signal, settings)
    for (const error of before.errors) {
      if (errors.length < MAX_ERRORS_PER_CATEGORY) errors.push(error)
    }

    if (dryRun) {
      results.push({
        id,
        ok: errors.length === 0,
        dryRun: true,
        reclaimed: useTrash ? 0 : before.bytes,
        moved: useTrash ? before.bytes : 0,
        skippedCount: 0,
        skipped: [],
        ...(errors.length > 0 ? { error: errors.join('\n') } : {}),
      })
      continue
    }

    let moved = 0
    let reclaimed = 0
    let trashId = null
    if (useTrash) {
      const trashed = await trashDefinition(def, roots, settings, signal)
      for (const skipped of trashed.report.skipped) {
        if (report.skipped.length < MAX_SKIPPED_SAMPLES) report.skipped.push(skipped)
      }
      report.skippedCount += trashed.report.skippedCount
      errors.push(...trashed.errors)
      if (trashed.entry) {
        moved = trashed.entry.bytes
        trashId = trashed.entry.id
      }
    } else {
      const context = makeCleanupContext(roots, settings, signal, report)
      for (const target of targets) {
        throwIfAborted(signal)
        try {
          await clearTarget(target, roots, context)
        } catch (error) {
          if (isAbort(error)) throw error
          const label = displayPath(target.path, roots)
          if (errors.length < MAX_ERRORS_PER_CATEGORY) {
            errors.push(`${label}: ${describeError(error)}`)
          }
        }
      }
      const after = await measureDefinition(def, roots, signal, settings)
      reclaimed = Math.max(0, before.bytes - after.bytes)
      for (const error of after.errors) {
        if (errors.length < MAX_ERRORS_PER_CATEGORY) errors.push(error)
      }
    }

    const errorText = errors.length > 0 ? errors.slice(0, MAX_ERRORS_PER_CATEGORY).join('\n') : null
    results.push({
      id,
      ok: errors.length === 0 && report.skippedCount === 0,
      dryRun: false,
      reclaimed,
      moved,
      skippedCount: report.skippedCount,
      skipped: report.skipped,
      ...(trashId ? { trashId } : {}),
      ...(errorText ? { error: errorText } : {}),
    })
  }

  if (!dryRun) {
    try {
      await purgeExpiredTrash(roots, settings, signal)
    } catch (error) {
      if (isAbort(error)) throw error
    }
    const totalReclaimed = results.reduce((sum, result) => sum + (Number(result.reclaimed) || 0), 0)
    const totalMoved = results.reduce((sum, result) => sum + (Number(result.moved) || 0), 0)
    const totalSkipped = results.reduce((sum, result) => sum + (Number(result.skippedCount) || 0), 0)
    await appendHistory(
      {
        trigger: trigger ?? 'manual',
        results,
        reclaimed: totalReclaimed,
        moved: totalMoved,
        skipped: totalSkipped,
      },
      roots,
      settings,
    )
  }
  return { results }
}

async function clearTarget(target, roots, context) {
  throwIfAborted(context.signal)
  const rootPath = roots[target.root]
  ensureInsideRoot(roots.path, rootPath, target.path)
  if (isExcluded(target.path, context.exclusions, roots.path)) return
  let stats
  try {
    stats = await lstat(target.path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return
    throw error
  }
  await ensureRealInsideRoot(roots, rootPath, target.path, stats)
  const cutoff = target.mode.kind === 'age' ? Date.now() - target.mode.days * DAY_MS : null
  if (stats.isDirectory()) {
    await clearDirectory(target.path, cutoff, context)
    return
  }
  if (cutoff !== null && stats.mtimeMs >= cutoff) return
  await removeFileWithRetry(target.path, context.signal, context.retries)
}

async function clearDirectory(directory, cutoff, context) {
  throwIfAborted(context.signal)
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    throwIfAborted(context.signal)
    const entryPath = join(directory, entry.name)
    if (isExcluded(entryPath, context.exclusions, context.pathApi)) continue
    try {
      let stats
      try {
        stats = await lstat(entryPath)
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue
        throw error
      }
      if (stats.isDirectory()) {
        await clearDirectory(entryPath, cutoff, context)
        try {
          await retryOperation(() => rmdir(entryPath), context.signal, context.retries)
        } catch (error) {
          if (
            error.code !== 'ENOTEMPTY' &&
            error.code !== 'EEXIST' &&
            error.code !== 'ENOENT'
          ) {
            recordSkipped(context, entryPath, error)
          }
        }
        continue
      }
      if (cutoff !== null && stats.mtimeMs >= cutoff) continue
      await removeFileWithRetry(entryPath, context.signal, context.retries)
    } catch (error) {
      if (isAbort(error)) throw error
      recordSkipped(context, entryPath, error)
    }
  }
}

function removeFileWithRetry(targetPath, signal, retries) {
  return retryOperation(() => rm(targetPath, { force: true }), signal, retries)
}

async function movePathWithRetry(source, destination, signal, retries) {
  await mkdir(pathModule.dirname(destination), { recursive: true })
  try {
    await retryOperation(() => rename(source, destination), signal, retries)
    return
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error
  }
  // Recycle-bin moves can cross filesystems; copy then remove the source.
  await cp(source, destination, {
    recursive: true,
    force: false,
    errorOnExist: true,
    preserveTimestamps: true,
    verbatimSymlinks: true,
  })
  await rm(source, { recursive: true, force: true, maxRetries: retries, retryDelay: LOCK_RETRY_DELAY_MS })
}

// ---------------------------------------------------------------------------
// Recycle bin
// ---------------------------------------------------------------------------

function isSafeEntryId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(value)
}

function trashEntryDir(roots, entryId) {
  return join(trashDir(roots), entryId)
}

async function readTrashMeta(entryDir) {
  const meta = await readJsonFile(join(entryDir, 'meta.json'), null)
  if (!isPlainObject(meta) || typeof meta.id !== 'string' || !Array.isArray(meta.items)) return null
  if (!isSafeEntryId(meta.id)) return null
  return {
    version: 1,
    id: meta.id,
    categoryId: typeof meta.categoryId === 'string' ? meta.categoryId : 'unknown',
    createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : new Date(0).toISOString(),
    expiresAt: typeof meta.expiresAt === 'string' ? meta.expiresAt : new Date(0).toISOString(),
    items: meta.items.filter(
      (item) =>
        isPlainObject(item) &&
        typeof item.originalPath === 'string' &&
        typeof item.storedName === 'string' &&
        /^[A-Za-z0-9-]{1,80}$/.test(item.storedName) &&
        (item.root === 'home' || item.root === 'dshHome'),
    ),
    bytes: Number.isFinite(meta.bytes) ? Math.max(0, meta.bytes) : 0,
    files: Number.isFinite(meta.files) ? Math.max(0, meta.files) : 0,
  }
}

async function trashDefinition(def, roots, settings, signal) {
  const id = randomUUID()
  const entryDir = trashEntryDir(roots, id)
  const filesDir = join(entryDir, 'files')
  await mkdir(filesDir, { recursive: true })
  const now = Date.now()
  const entry = {
    version: 1,
    id,
    categoryId: def.id,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + settings.trashRetentionDays * DAY_MS).toISOString(),
    items: [],
    bytes: 0,
    files: 0,
  }
  const report = { skipped: [], skippedCount: 0 }
  const errors = []
  const context = makeCleanupContext(roots, settings, signal, report)
  let targets = []
  try {
    targets = await targetsOf(def)
  } catch (error) {
    if (isAbort(error)) throw error
    errors.push(describeError(error))
    targets = []
  }
  for (const target of targets) {
    throwIfAborted(signal)
    try {
      const rootPath = roots[target.root]
      ensureInsideRoot(roots.path, rootPath, target.path)
      if (isExcluded(target.path, settings.excludePaths, roots.path)) continue
      let stats
      try {
        stats = await lstat(target.path)
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue
        throw error
      }
      await ensureRealInsideRoot(roots, rootPath, target.path, stats)
      const sourcePaths = []
      if (stats.isDirectory()) {
        const entries = await readdir(target.path, { withFileTypes: true })
        for (const child of entries) sourcePaths.push(join(target.path, child.name))
      } else {
        sourcePaths.push(target.path)
      }
      for (const sourcePath of sourcePaths) {
        throwIfAborted(signal)
        if (
          isExcluded(sourcePath, settings.excludePaths, roots.path) ||
          containsExclusion(sourcePath, settings.excludePaths, roots.path)
        ) {
          continue
        }
        try {
          const counted = await measurePath(sourcePath, null, signal, [], roots.path)
          const storedName = randomUUID()
          await movePathWithRetry(sourcePath, join(filesDir, storedName), signal, settings.lockRetries)
          entry.items.push({
            originalPath: sourcePath,
            root: target.root,
            storedName,
            bytes: counted.bytes,
            files: counted.files,
          })
          entry.bytes += counted.bytes
          entry.files += counted.files
        } catch (error) {
          if (isAbort(error)) throw error
          recordSkipped(context, sourcePath, error)
        }
      }
    } catch (error) {
      if (isAbort(error)) throw error
      const label = displayPath(target.path, roots)
      if (errors.length < MAX_ERRORS_PER_CATEGORY) {
        errors.push(`${label}: ${describeError(error)}`)
      }
    }
  }
  if (entry.items.length > 0) {
    await writeJsonFile(join(entryDir, 'meta.json'), entry)
    return { entry, report, errors }
  }
  try {
    await rm(entryDir, { recursive: true, force: true })
  } catch {
    // Ignore cleanup of an empty entry.
  }
  return { entry: null, report, errors }
}

async function purgeExpiredTrash(roots, settings, signal) {
  const directory = trashDir(roots)
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return 0
    throw error
  }
  const now = Date.now()
  let removed = 0
  for (const entry of entries) {
    throwIfAborted(signal)
    if (!entry.isDirectory() || !isSafeEntryId(entry.name)) continue
    const entryDir = join(directory, entry.name)
    const meta = await readTrashMeta(entryDir)
    if (!meta) continue
    if (Date.parse(meta.expiresAt) > now) continue
    try {
      await rm(entryDir, { recursive: true, force: true })
      removed += 1
    } catch {
      // Retry on a later pass.
    }
  }
  return removed
}

async function listTrash(roots, settings, signal) {
  await purgeExpiredTrash(roots, settings, signal)
  const directory = trashDir(roots)
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const list = []
  for (const entry of entries) {
    throwIfAborted(signal)
    if (!entry.isDirectory() || !isSafeEntryId(entry.name)) continue
    const entryDir = join(directory, entry.name)
    const meta = await readTrashMeta(entryDir)
    if (!meta) continue
    list.push({
      id: meta.id,
      categoryId: meta.categoryId,
      createdAt: meta.createdAt,
      expiresAt: meta.expiresAt,
      bytes: meta.bytes,
      files: meta.files,
      itemCount: meta.items.length,
      paths: meta.items.slice(0, 20).map((item) => displayPath(item.originalPath, roots)),
    })
  }
  list.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
  return list.slice(0, 200)
}

async function restoreTrash(entryId, roots, settings, signal) {
  const entryDir = trashEntryDir(roots, entryId)
  const meta = await readTrashMeta(entryDir)
  if (!meta) throw badRequest(`trash entry not found: ${entryId}`)
  const restored = []
  const failed = []
  const remaining = []
  for (const item of meta.items) {
    throwIfAborted(signal)
    if (isExcluded(item.originalPath, settings.excludePaths, roots.path)) {
      failed.push({ path: displayPath(item.originalPath, roots), message: 'excluded by settings' })
      remaining.push(item)
      continue
    }
    try {
      const rootPath = roots[item.root]
      ensureInsideRoot(roots.path, rootPath, item.originalPath)
      const destination = item.originalPath
      try {
        await lstat(destination)
        throw requestError('restore-conflict', 'destination already exists')
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
      }
      await mkdir(pathModule.dirname(destination), { recursive: true })
      const source = join(entryDir, 'files', item.storedName)
      await movePathWithRetry(source, destination, signal, settings.lockRetries)
      restored.push({ path: displayPath(destination, roots) })
    } catch (error) {
      if (isAbort(error)) throw error
      failed.push({ path: displayPath(item.originalPath, roots), message: describeError(error) })
      remaining.push(item)
    }
  }
  if (remaining.length === 0) {
    try {
      await rm(entryDir, { recursive: true, force: true })
    } catch {
      // Ignore cleanup failure of an empty entry.
    }
  } else {
    meta.items = remaining
    meta.bytes = remaining.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0)
    meta.files = remaining.reduce((sum, item) => sum + (Number(item.files) || 0), 0)
    await writeJsonFile(join(entryDir, 'meta.json'), meta)
  }
  return {
    entryId,
    restored,
    failed,
    entries: await listTrash(roots, settings, signal),
  }
}

async function emptyTrash(roots, settings, entryId, signal) {
  const directory = trashDir(roots)
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return { removed: 0, entries: [] }
    throw error
  }
  let removed = 0
  for (const entry of entries) {
    throwIfAborted(signal)
    if (!entry.isDirectory() || !isSafeEntryId(entry.name)) continue
    if (entryId !== undefined && entry.name !== entryId) continue
    try {
      await rm(join(directory, entry.name), { recursive: true, force: true })
      removed += 1
    } catch (error) {
      if (isAbort(error)) throw error
    }
  }
  return { removed, entries: await listTrash(roots, settings, signal) }
}

// ---------------------------------------------------------------------------
// Automatic cleanup
// ---------------------------------------------------------------------------

function startAutoCleaner() {
  let running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      await runAutoCleanCheck()
    } catch (error) {
      if (!isAbort(error)) {
        console.error('[dsh-storage-cleaner] auto cleanup failed:', describeError(error))
      }
    } finally {
      running = false
    }
  }, AUTO_CHECK_INTERVAL_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}

/**
 * Run one automatic-cleanup tick. Exported for tests.
 * @param {number} [now]
 */
export async function runAutoCleanCheck(now = Date.now()) {
  const roots = resolveRoots()
  const settings = await loadSettings(roots)
  if (!settings.autoClean.enabled) return null
  const state = await loadAutoState(roots)
  const intervalMs = settings.autoClean.intervalMinutes * 60_000
  if (state.lastCheckAt > 0 && now - state.lastCheckAt < intervalMs) return null
  const disk = await diskInfo(roots)
  if (!disk || !Number.isFinite(disk.total) || disk.total <= 0) {
    await saveAutoState({ version: 1, lastCheckAt: now }, roots)
    return null
  }
  const usedPercent = (disk.used / disk.total) * 100
  if (usedPercent < settings.autoClean.thresholdPercent) {
    await saveAutoState({ version: 1, lastCheckAt: now }, roots)
    return null
  }
  const defs = definitions(roots, settings)
  const known = new Map(defs.map((def) => [def.id, def]))
  const scanned = await mapLimit(defs, SCAN_CONCURRENCY, (def) =>
    scanCategory(def, roots, undefined, settings),
  )
  const minBytes = Math.round(settings.autoClean.minCategoryMB * 1024 * 1024)
  const ids = scanned
    .filter(
      (category) =>
        category.risk === 'safe' &&
        category.exists === true &&
        !category.error &&
        Number(category.bytes) >= minBytes &&
        Number(category.bytes) > 0,
    )
    .map((category) => category.id)
  await saveAutoState({ version: 1, lastCheckAt: now }, roots)
  if (ids.length === 0) return { skipped: true }
  return clearCategories(ids, known, {
    signal: undefined,
    settings,
    roots,
    dryRun: false,
    trigger: 'auto',
  })
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  const count = Math.min(Math.max(1, limit), items.length)
  const workers = Array.from({ length: count }, async () => {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

function requestError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function abortError() {
  const error = new Error('cancelled')
  error.name = 'AbortError'
  error.code = 'aborted'
  return error
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError()
}

function isAbort(error) {
  return error?.name === 'AbortError' || error?.code === 'aborted'
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

function failure(code, message, details = {}) {
  return { ok: false, error: { code, message, details } }
}
