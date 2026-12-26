import assert from 'node:assert/strict'
import { definitions, resolveRoots } from '../index.js'

function byId(platform, env, home) {
  const roots = resolveRoots({ platform, env, home })
  const map = new Map(definitions(roots).map((def) => [def.id, def]))
  assert.equal(map.size, 28)
  return map
}

function targetPath(def) {
  return def.targets[0].path
}

// Linux defaults.
{
  const home = '/home/tester'
  const map = byId('linux', {}, home)
  const expected = {
    'pnpm-store': '/home/tester/.local/share/pnpm/store',
    'pnpm-cache': '/home/tester/.cache/pnpm',
    'npm-npx': '/home/tester/.npm/_npx',
    'npm-cache': '/home/tester/.npm/_cacache',
    'uv-cache': '/home/tester/.cache/uv',
    'pub-cache': '/home/tester/.pub-cache/hosted',
    'nuget-packages': '/home/tester/.nuget/packages',
    'nuget-http': '/home/tester/.local/share/NuGet/v3-cache',
    'zig-cache': '/home/tester/.cache/zig',
    'node-gyp': '/home/tester/.cache/node-gyp',
    'dart-server': '/home/tester/.dartServer',
    'chrome-cache': '/home/tester/.cache/google-chrome-for-testing-headless',
    'billion-log': '/home/tester/.local/state/billion-context/bili.log.archive',
    playwright: '/home/tester/.cache/ms-playwright',
    'bun-cache': '/home/tester/.bun/install/cache',
    'yarn-cache': '/home/tester/.cache/yarn',
    'go-cache': '/home/tester/go/pkg/mod',
    'pip-cache': '/home/tester/.cache/pip',
    'maven-repo': '/home/tester/.m2/repository',
  }
  for (const [id, path] of Object.entries(expected)) {
    assert.equal(targetPath(map.get(id)), path, `linux ${id}`)
  }
  assert.equal(targetPath(map.get('chrome-profile')), '/home/tester/.config/google-chrome-for-testing-headless')
  assert.equal(targetPath(map.get('dsh-request-cache')), '/home/tester/.dsh/cache')
}

// Linux environment overrides and tilde expansion.
{
  const home = '/home/tester'
  const map = byId(
    'linux',
    {
      DSH_HOME: '~/custom-dsh',
      XDG_CACHE_HOME: '/xdg/cache',
      XDG_DATA_HOME: '/xdg/data',
      XDG_STATE_HOME: '/xdg/state',
      XDG_CONFIG_HOME: '/xdg/config',
      PNPM_HOME: '/opt/pnpm',
      npm_config_cache: '/npm-cache',
      UV_CACHE_DIR: '~/uv',
      NUGET_HTTP_CACHE_PATH: '/nuget-http',
      PLAYWRIGHT_BROWSERS_PATH: '0',
    },
    home,
  )
  assert.equal(targetPath(map.get('dsh-request-cache')), '/home/tester/custom-dsh/cache')
  assert.equal(targetPath(map.get('pnpm-store')), '/opt/pnpm/store')
  assert.equal(targetPath(map.get('pnpm-cache')), '/xdg/cache/pnpm')
  assert.equal(targetPath(map.get('npm-npx')), '/npm-cache/_npx')
  assert.equal(targetPath(map.get('npm-cache')), '/npm-cache/_cacache')
  assert.equal(targetPath(map.get('uv-cache')), '/home/tester/uv')
  assert.equal(targetPath(map.get('nuget-http')), '/nuget-http')
  assert.equal(targetPath(map.get('zig-cache')), '/xdg/cache/zig')
  assert.equal(targetPath(map.get('node-gyp')), '/xdg/cache/node-gyp')
  assert.equal(targetPath(map.get('chrome-cache')), '/xdg/cache/google-chrome-for-testing-headless')
  assert.equal(targetPath(map.get('chrome-profile')), '/xdg/config/google-chrome-for-testing-headless')
  assert.equal(targetPath(map.get('billion-log')), '/xdg/state/billion-context/bili.log.archive')
  assert.deepEqual(map.get('playwright').targets, [])
}

// macOS defaults.
{
  const home = '/Users/tester'
  const map = byId('darwin', {}, home)
  const expected = {
    'pnpm-store': '/Users/tester/Library/pnpm/store',
    'pnpm-cache': '/Users/tester/Library/Caches/pnpm',
    'npm-npx': '/Users/tester/.npm/_npx',
    'uv-cache': '/Users/tester/Library/Caches/uv',
    'pub-cache': '/Users/tester/.pub-cache/hosted',
    'nuget-packages': '/Users/tester/.nuget/packages',
    'node-gyp': '/Users/tester/Library/Caches/node-gyp',
    'chrome-cache': '/Users/tester/Library/Caches/google-chrome-for-testing-headless',
    'billion-log': '/Users/tester/.local/state/billion-context/bili.log.archive',
    playwright: '/Users/tester/Library/Caches/ms-playwright',
    'bun-cache': '/Users/tester/.bun/install/cache',
    'yarn-cache': '/Users/tester/Library/Caches/Yarn',
    'go-cache': '/Users/tester/go/pkg/mod',
    'pip-cache': '/Users/tester/Library/Caches/pip',
    'maven-repo': '/Users/tester/.m2/repository',
  }
  for (const [id, path] of Object.entries(expected)) {
    assert.equal(targetPath(map.get(id)), path, `darwin ${id}`)
  }
  assert.equal(
    targetPath(map.get('chrome-profile')),
    '/Users/tester/Library/Application Support/google-chrome-for-testing-headless',
  )
  assert.equal(targetPath(map.get('dsh-request-cache')), '/Users/tester/.dsh/cache')
}

// Windows defaults.
{
  const home = 'C:\\Users\\tester'
  const map = byId('win32', {}, home)
  const local = 'C:\\Users\\tester\\AppData\\Local'
  const expected = {
    'pnpm-store': `${local}\\pnpm\\store`,
    'pnpm-cache': `${local}\\pnpm-cache`,
    'npm-npx': `${local}\\npm-cache\\_npx`,
    'npm-cache': `${local}\\npm-cache\\_cacache`,
    'uv-cache': `${local}\\uv\\cache`,
    'pub-cache': `${local}\\Pub\\Cache\\hosted`,
    'nuget-packages': 'C:\\Users\\tester\\.nuget\\packages',
    'nuget-http': `${local}\\NuGet\\v3-cache`,
    'zig-cache': `${local}\\zig`,
    'node-gyp': `${local}\\node-gyp\\Cache`,
    'dart-server': 'C:\\Users\\tester\\.dartServer',
    'chrome-cache': `${local}\\google-chrome-for-testing-headless`,
    'billion-log': 'C:\\Users\\tester\\.local\\state\\billion-context\\bili.log.archive',
    playwright: `${local}\\ms-playwright`,
    'bun-cache': 'C:\\Users\\tester\\.bun\\install\\cache',
    'yarn-cache': `${local}\\Yarn\\Cache`,
    'go-cache': 'C:\\Users\\tester\\go\\pkg\\mod',
    'pip-cache': `${local}\\pip\\Cache`,
    'maven-repo': 'C:\\Users\\tester\\.m2\\repository',
  }
  for (const [id, path] of Object.entries(expected)) {
    assert.equal(targetPath(map.get(id)), path, `win32 ${id}`)
  }
  assert.equal(
    targetPath(map.get('chrome-profile')),
    'C:\\Users\\tester\\AppData\\Roaming\\google-chrome-for-testing-headless',
  )
  assert.equal(targetPath(map.get('dsh-request-cache')), 'C:\\Users\\tester\\.dsh\\cache')
}

// Windows environment overrides and case-insensitive DSH_HOME.
{
  const home = 'D:\\home\\tester'
  const map = byId(
    'win32',
    {
      dsh_home: 'D:\\data\\dsh',
      LOCALAPPDATA: 'D:\\local',
      APPDATA: 'D:\\roaming',
      XDG_CACHE_HOME: 'D:\\xdg-cache',
      PNPM_HOME: 'D:\\pnpm-home',
      npm_config_cache: 'D:\\npm-cache',
      PLAYWRIGHT_BROWSERS_PATH: '0',
    },
    home,
  )
  assert.equal(targetPath(map.get('dsh-request-cache')), 'D:\\data\\dsh\\cache')
  assert.equal(targetPath(map.get('pnpm-store')), 'D:\\pnpm-home\\store')
  assert.equal(targetPath(map.get('pnpm-cache')), 'D:\\xdg-cache\\pnpm')
  assert.equal(targetPath(map.get('npm-npx')), 'D:\\npm-cache\\_npx')
  assert.equal(targetPath(map.get('npm-cache')), 'D:\\npm-cache\\_cacache')
  assert.equal(targetPath(map.get('uv-cache')), 'D:\\xdg-cache\\uv')
  assert.equal(targetPath(map.get('node-gyp')), 'D:\\xdg-cache\\node-gyp')
  assert.equal(targetPath(map.get('chrome-cache')), 'D:\\local\\google-chrome-for-testing-headless')
  assert.equal(targetPath(map.get('chrome-profile')), 'D:\\roaming\\google-chrome-for-testing-headless')
  assert.equal(targetPath(map.get('nuget-http')), 'D:\\local\\NuGet\\v3-cache')
  assert.deepEqual(map.get('playwright').targets, [])
}

console.log('platform tests passed')
