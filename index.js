/**
 * Host half of `dsh-storage-cleaner`.
 *
 * Exposes two authenticated routes for the Settings page:
 *
 * - `POST /api/storage-cleaner/scan`  → measured, selectable cleanup categories.
 * - `POST /api/storage-cleaner/clear` → clears explicitly requested categories.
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

import { lstat, readdir, realpath, rmdir, rm, statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import pathModule from 'node:path'

const { join, posix, win32 } = pathModule

const ROUTE_PREFIX = '/api/storage-cleaner'
const SCAN_PATH = `${ROUTE_PREFIX}/scan`
const CLEAR_PATH = `${ROUTE_PREFIX}/clear`
const DAY_MS = 24 * 60 * 60 * 1000
const AGE_DAYS = 7
const SCAN_CONCURRENCY = 4
const MAX_ERRORS_PER_CATEGORY = 3
const MAX_CLEAR_IDS = 64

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
  })
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleScan(request) {
  try {
    const value = await scanStorage(request.signal)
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
    const defs = definitions(resolveRoots())
    const known = new Map(defs.map((def) => [def.id, def]))
    const unknown = ids.filter((id) => !known.has(id))
    if (unknown.length > 0) {
      return jsonResponse(400, failure('unknown-category', `unknown category: ${unknown.join(', ')}`))
    }
    const value = await clearCategories(ids, known, request.signal)
    return jsonResponse(200, { ok: true, value })
  } catch (error) {
    if (isAbort(error)) return jsonResponse(499, failure('aborted', 'clear cancelled'))
    if (error?.code === 'bad-request') return jsonResponse(400, failure('bad-request', describeError(error)))
    return jsonResponse(500, failure('clear-failed', describeError(error)))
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
// Category definitions
// ---------------------------------------------------------------------------

/**
 * A category is a fixed, named cleanup target. `targets` is either an array of
 * target descriptors or a function returning one (used when profile folders
 * have to be discovered at request time).
 *
 * @param {ReturnType<typeof resolveRoots>} roots
 */
export function definitions(roots) {
  const { path: pathApi, home, platform } = roots
  const bases = platformBases(roots)
  const xdgCache = envPath(roots, 'XDG_CACHE_HOME')
  const xdgData = envPath(roots, 'XDG_DATA_HOME')
  const xdgState = envPath(roots, 'XDG_STATE_HOME')
  const localAppData = bases.localAppData

  const target = (root, mode, ...segments) => ({
    root,
    mode,
    path: pathApi.join(roots[root], ...segments),
  })
  const targetAt = (root, mode, absolutePath) => ({ root, mode, path: absolutePath })
  const all = (root, ...segments) => target(root, { kind: 'all' }, ...segments)
  const old = (root, ...segments) => target(root, { kind: 'age', days: AGE_DAYS }, ...segments)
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
    def('dsh-trash', 'caution', 'danger', false, [all('dshHome', 'dsh-delete-session-trash')]),
  ]
}

async function targetsOf(def) {
  return typeof def.targets === 'function' ? await def.targets() : def.targets
}

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------

async function scanStorage(signal) {
  const roots = resolveRoots()
  const defs = definitions(roots)
  const disk = await diskInfo(roots)
  const categories = await mapLimit(defs, SCAN_CONCURRENCY, (def) => scanCategory(def, roots, signal))
  return { categories, disk }
}

async function scanCategory(def, roots, signal) {
  const result = {
    id: def.id,
    group: def.group,
    risk: def.risk,
    defaultSelected: def.defaultSelected,
    ageDays: null,
    displayPaths: [],
    bytes: 0,
    files: 0,
    exists: false,
    error: null,
  }
  const errors = []
  for (const target of await targetsOf(def)) {
    throwIfAborted(signal)
    const label = displayPath(target.path, roots)
    if (target.mode.kind === 'age') result.ageDays = target.mode.days
    try {
      const measured = await measureTarget(target, roots, signal)
      if (!measured.exists) continue
      result.exists = true
      if (!result.displayPaths.includes(label)) result.displayPaths.push(label)
      result.bytes += measured.bytes
      result.files += measured.files
    } catch (error) {
      if (isAbort(error)) throw error
      result.exists = true
      if (!result.displayPaths.includes(label)) result.displayPaths.push(label)
      if (errors.length < MAX_ERRORS_PER_CATEGORY) errors.push(`${label}: ${describeError(error)}`)
    }
  }
  if (errors.length > 0) result.error = errors.join('\n')
  return result
}

async function measureTarget(target, roots, signal) {
  throwIfAborted(signal)
  const rootPath = roots[target.root]
  ensureInsideRoot(roots.path, rootPath, target.path)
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
  const counted = await measurePath(target.path, cutoff, signal)
  return { exists: true, ...counted }
}

/**
 * Count file bytes and file count below `path`. Directories are always
 * traversed; in age mode only files (and symlinks) older than `cutoff` count.
 */
async function measurePath(path, cutoff, signal) {
  throwIfAborted(signal)
  let stats
  try {
    stats = await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { bytes: 0, files: 0 }
    throw error
  }
  if (stats.isDirectory()) {
    let bytes = 0
    let files = 0
    const entries = await readdir(path, { withFileTypes: true })
    for (const entry of entries) {
      const counted = await measurePath(join(path, entry.name), cutoff, signal)
      bytes += counted.bytes
      files += counted.files
    }
    return { bytes, files }
  }
  if (cutoff !== null && stats.mtimeMs >= cutoff) return { bytes: 0, files: 0 }
  return { bytes: stats.size, files: 1 }
}

async function diskInfo(roots) {
  for (const path of [roots.dshHome, roots.home]) {
    try {
      const stats = await statfs(path)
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

async function clearCategories(ids, known, signal) {
  const roots = resolveRoots()
  const results = []
  for (const id of ids) {
    throwIfAborted(signal)
    const def = known.get(id)
    const errors = []
    let targets = []
    try {
      targets = await targetsOf(def)
    } catch (error) {
      if (isAbort(error)) throw error
      errors.push(describeError(error))
    }
    for (const target of targets) {
      throwIfAborted(signal)
      try {
        await clearTarget(target, roots, signal)
      } catch (error) {
        if (isAbort(error)) throw error
        const label = displayPath(target.path, roots)
        if (errors.length < MAX_ERRORS_PER_CATEGORY) errors.push(`${label}: ${describeError(error)}`)
      }
    }
    results.push(errors.length > 0 ? { id, ok: false, error: errors.join('\n') } : { id, ok: true })
  }
  return { results }
}

async function clearTarget(target, roots, signal) {
  throwIfAborted(signal)
  const rootPath = roots[target.root]
  ensureInsideRoot(roots.path, rootPath, target.path)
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
    await clearDirectory(target.path, cutoff, signal)
    return
  }
  if (cutoff !== null && stats.mtimeMs >= cutoff) return
  await rm(target.path, { force: true })
}

/**
 * Empty a directory while keeping the directory itself. In age mode only files
 * and symbolic links older than `cutoff` are removed. Symlinks are unlinked,
 * never followed.
 */
async function clearDirectory(directory, cutoff, signal) {
  throwIfAborted(signal)
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    throwIfAborted(signal)
    const entryPath = join(directory, entry.name)
    let stats
    try {
      stats = await lstat(entryPath)
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue
      throw error
    }
    if (stats.isDirectory()) {
      await clearDirectory(entryPath, cutoff, signal)
      try {
        await rmdir(entryPath)
      } catch (error) {
        if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST' && error.code !== 'ENOENT') {
          throw error
        }
      }
      continue
    }
    if (cutoff !== null && stats.mtimeMs >= cutoff) continue
    await rm(entryPath, { force: true })
  }
}

// ---------------------------------------------------------------------------
// Safety helpers
// ---------------------------------------------------------------------------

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
