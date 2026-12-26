/**
 * Client half of `dsh-storage-cleaner`.
 *
 * Adds a "Storage Cleanup" section to Settings. The section lists fixed, safe
 * cleanup categories with measured sizes, lets the user choose what to remove,
 * and asks for confirmation before issuing per-category clear requests to the
 * Host.
 *
 * Everything lives in this file except the plugin metadata dictionaries; only
 * `--dsw-*` theme tokens are used for colors, radii, and elevation.
 *
 * @module dsh-storage-cleaner/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-storage-cleaner',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const { useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const NS = 'storage-cleaner'
    const ROUTE = 'api/storage-cleaner/'
    const GROUP_ORDER = { dsh: 0, dev: 1, temp: 2, caution: 3 }
    const numberFormat = new Intl.NumberFormat()
    const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

    const ERROR_KEYS = {
      'bad-request': 'error.badRequest',
      'unknown-category': 'error.unknownCategory',
      'scan-failed': 'error.scanFailed',
      'clear-failed': 'error.clearFailed',
      refused: 'error.refused',
      'outside-root': 'error.outsideRoot',
      aborted: 'error.aborted',
      unauthorized: 'error.unauthorized',
      malformed: 'error.malformed',
      connection: 'error.connection',
    }

    // -----------------------------------------------------------------------
    // Locale dictionaries
    // -----------------------------------------------------------------------

    const CATEGORY_ZH = {
      'dsh-request-cache': ['请求图片缓存', '会话中图片请求的本地缓存，删除后会按需重新获取。'],
      'dsh-projection-cache': ['会话投影缓存', '由会话记录派生的索引缓存，可自动重建。'],
      'pnpm-store': ['pnpm 全局包存储', '已下载的包内容，可重新下载；若项目以符号链接引用，清理后需重新安装依赖。'],
      'pnpm-cache': ['pnpm 元数据缓存', '包索引和元数据缓存，可重新生成。'],
      'npm-npx': ['npx 临时安装', 'npx 下载的临时工具包，下次运行时会重新安装。'],
      'npm-cache': ['npm 下载缓存', 'npm 的包内容缓存，可重新下载。'],
      'uv-cache': ['uv 缓存', 'uv 的 Python 包与构建缓存。'],
      'pub-cache': ['Dart / Flutter 包缓存', 'pub 已下载的托管包，下次解析依赖时重新获取。'],
      'nuget-packages': ['NuGet 包缓存', '.NET 已还原的包，可重新下载。'],
      'nuget-http': ['NuGet HTTP 缓存', 'NuGet 的 HTTP 响应缓存。'],
      'zig-cache': ['Zig 缓存', 'Zig 编译缓存和已下载的依赖。'],
      'node-gyp': ['Node 编译缓存', 'Node 原生模块的编译缓存。'],
      'dart-server': ['Dart 分析服务缓存', 'Dart 分析服务器缓存，可自动重建。'],
      'chrome-cache': ['无头 Chrome 缓存', '自动化测试用 Chrome 的缓存，不影响测试配置。'],
      'dsh-temp': ['DSH 临时文件', '临时文件，只清理 7 天前的内容。'],
      'dsh-logs': ['DSH 旧日志', '启动日志和插件管理器旧日志，只清理 7 天前的内容。'],
      'billion-log': ['billion-context 旧日志', '轮转归档的旧日志，删除不影响会话数据。'],
      playwright: ['Playwright 浏览器', '已安装的浏览器二进制，清理后运行测试前需要重新安装。'],
      'chrome-profile': ['无头 Chrome 配置', '测试浏览器的配置、扩展和数据。'],
      'dsh-trash': ['已删除会话的备份', '旧会话删除插件留下的备份，删除后无法恢复。'],
    }

    const CATEGORY_EN = {
      'dsh-request-cache': ['Request image cache', 'Local cache of images requested in sessions; fetched again when needed.'],
      'dsh-projection-cache': ['Session projection cache', 'Derived index of session logs; rebuilt automatically.'],
      'pnpm-store': ['pnpm global store', 'Downloaded package contents, fetched again when needed. Projects that link to it may need dependencies reinstalled.'],
      'pnpm-cache': ['pnpm metadata cache', 'Package index and metadata cache; regenerated as needed.'],
      'npm-npx': ['npx temporary installs', 'Temporary tool packages fetched by npx; reinstalled on next use.'],
      'npm-cache': ['npm download cache', 'Cached package tarballs; downloaded again as needed.'],
      'uv-cache': ['uv cache', 'uv Python package and build cache.'],
      'pub-cache': ['Dart / Flutter package cache', 'Downloaded hosted pub packages; fetched again when resolving dependencies.'],
      'nuget-packages': ['NuGet package cache', 'Restored .NET packages; downloaded again as needed.'],
      'nuget-http': ['NuGet HTTP cache', 'NuGet HTTP response cache.'],
      'zig-cache': ['Zig cache', 'Zig compilation cache and fetched dependencies.'],
      'node-gyp': ['Node build cache', 'Compilation cache for native Node modules.'],
      'dart-server': ['Dart analysis server cache', 'Dart analysis server cache; rebuilt automatically.'],
      'chrome-cache': ['Headless Chrome cache', 'Cache of the Chrome used by automated tests; test profiles are unaffected.'],
      'dsh-temp': ['DSH temporary files', 'Temporary files older than 7 days only.'],
      'dsh-logs': ['DSH old logs', 'Startup and plugin-manager logs older than 7 days only.'],
      'billion-log': ['billion-context old log', 'Rotated archive log; deleting it does not affect session data.'],
      playwright: ['Playwright browsers', 'Installed browser binaries; reinstall before running tests.'],
      'chrome-profile': ['Headless Chrome profiles', 'Test browser profiles, extensions, and data.'],
      'dsh-trash': ['Deleted-session backups', 'Backups left by an older session-deletion plugin; irreversible.'],
    }

    const UI_ZH = {
      nav: '存储清理',
      title: '存储清理',
      lede: '清除可重新生成的缓存和过期的临时文件，释放磁盘空间。不会触碰会话记录、附件、凭据或项目文件。',
      loading: '正在统计占用…',
      diskTitle: '磁盘占用',
      diskUsed: '已用 {used} / {total}，可用 {free}',
      diskPercent: '{percent}% 已用',
      diskAria: '磁盘占用比例',
      diskUnknown: '暂时无法读取磁盘占用。',
      toolsLabel: '清理选项',
      selectAll: '全选',
      selectNone: '全不选',
      refresh: '重新统计',
      refreshing: '统计中…',
      files: '{count} 个文件',
      ageTag: '只清 {days} 天前',
      unreadable: '无法读取',
      emptyTitle: '没有可清理的内容',
      emptyBody: '当前未发现缓存或旧临时文件。',
      errorTitle: '统计失败',
      retry: '重试',
      errorConnection: '无法连接 Host，请稍后重试。',
      errorMalformed: 'Host 返回了无法识别的响应。',
      errorHttp: '请求失败（HTTP {status}）。',
      errorUnknown: '发生未知错误。',
      errorBadRequest: '请求无效。',
      errorUnknownCategory: '包含未知的清理分类。',
      errorScanFailed: '统计失败。',
      errorClearFailed: '清理失败。',
      errorRefused: '出于安全考虑，已拒绝处理某个路径。',
      errorOutsideRoot: '路径不在允许清理的范围内，已拒绝。',
      errorAborted: '操作已取消。',
      errorUnauthorized: '登录状态已失效，请刷新页面后重试。',
      noticeCleared: '已清理所选内容，约释放 {size}。',
      noticeClearPartial: '已清理部分内容（约 {size}），但有 {count} 项未能完全清理。',
      noticeClearAllFailed: '清理失败：{count} 项未能清理。',
      noticeScanFailed: '重新统计失败，显示的占用可能不是最新值。',
      noticeDetails: '查看详情',
      noticeMore: '另有 {count} 项未显示',
      selectedCount: '已选 {count} 项',
      approxFree: '预计释放 {size}',
      clear: '清理所选',
      footnoteOne: '显示的是内容大小；硬链接或重叠路径可能使实际释放量小于显示值。',
      footnoteTwo: '清理前会列出所选内容并弹出确认。删除后无法恢复，但缓存会按需重新生成。',
      dialogTitle: '确认清理所选内容？',
      dialogDesc: '以下内容会被删除，且无法恢复。缓存会按需重新生成，但可能需要重新下载。',
      dialogTotal: '共 {count} 项，约 {size}',
      dialogRisk: '包含谨慎项：请确认其中没有你仍需要的数据。',
      dialogCancel: '取消',
      dialogConfirm: '清理',
      dialogClearing: '清理中 {done}/{total}…',
      dialogClearingLabel: '清理进度',
      'group.dsh': 'DSH 缓存',
      'group.dev': '开发工具缓存',
      'group.temp': '临时文件与旧日志',
      'group.caution': '谨慎清理',
      'risk.safe': '安全',
      'risk.caution': '谨慎',
      'risk.danger': '不可恢复',
    }

    const UI_EN = {
      nav: 'Storage',
      title: 'Storage Cleanup',
      lede: 'Remove rebuildable caches and stale temporary files to free disk space. Session logs, attachments, credentials, and project files are never touched.',
      loading: 'Measuring disk usage…',
      diskTitle: 'Disk usage',
      diskUsed: '{used} of {total} used · {free} free',
      diskPercent: '{percent}% used',
      diskAria: 'Disk usage',
      diskUnknown: 'Disk usage is unavailable.',
      toolsLabel: 'Cleanup options',
      selectAll: 'Select all',
      selectNone: 'Select none',
      refresh: 'Rescan',
      refreshing: 'Scanning…',
      files: '{count} files',
      ageTag: 'older than {days} days',
      unreadable: 'Unreadable',
      emptyTitle: 'Nothing to clean',
      emptyBody: 'No caches or old temporary files were found.',
      errorTitle: 'Could not measure storage',
      retry: 'Try again',
      errorConnection: 'Cannot reach the Host. Try again shortly.',
      errorMalformed: 'The Host returned an unrecognized response.',
      errorHttp: 'Request failed (HTTP {status}).',
      errorUnknown: 'An unexpected error occurred.',
      errorBadRequest: 'Invalid request.',
      errorUnknownCategory: 'Includes an unknown cleanup category.',
      errorScanFailed: 'Could not measure storage.',
      errorClearFailed: 'Cleanup failed.',
      errorRefused: 'Refusing to process a path for safety.',
      errorOutsideRoot: 'A path was outside the allowed cleanup area and was refused.',
      errorAborted: 'The operation was cancelled.',
      errorUnauthorized: 'Your sign-in has expired. Refresh the page and try again.',
      noticeCleared: 'Cleaned the selected items, freeing about {size}.',
      noticeClearPartial: 'Cleaned some items (about {size}), but {count} could not be fully cleared.',
      noticeClearAllFailed: 'Cleanup failed: {count} items could not be cleared.',
      noticeScanFailed: 'Rescanning failed; displayed sizes may be stale.',
      noticeDetails: 'Details',
      noticeMore: '{count} more not shown',
      selectedCount: '{count} selected',
      approxFree: 'About {size} to free',
      clear: 'Clean up',
      footnoteOne: 'Sizes reflect file contents; hard links or overlapping paths can make the actual reclaimed space smaller.',
      footnoteTwo: 'The selected items are listed and confirmed before anything is removed. Deletion is permanent, but caches regenerate as needed.',
      dialogTitle: 'Clean up selected items?',
      dialogDesc: 'The following items will be removed permanently. Caches regenerate on demand but may need to be downloaded again.',
      dialogTotal: '{count} items · about {size}',
      dialogRisk: 'Includes caution items: make sure they contain no data you still need.',
      dialogCancel: 'Cancel',
      dialogConfirm: 'Clean up',
      dialogClearing: 'Cleaning {done}/{total}…',
      dialogClearingLabel: 'Cleanup progress',
      'group.dsh': 'DSH caches',
      'group.dev': 'Developer caches',
      'group.temp': 'Temporary files and old logs',
      'group.caution': 'Clean with care',
      'risk.safe': 'Safe',
      'risk.caution': 'Caution',
      'risk.danger': 'Irreversible',
    }

    function categoryMessages(categories) {
      const messages = {}
      for (const [id, [name, description]] of Object.entries(categories)) {
        messages[`cat.${id}.name`] = name
        messages[`cat.${id}.desc`] = description
      }
      return messages
    }

    const zh = { ...UI_ZH, ...categoryMessages(CATEGORY_ZH) }
    const en = { ...UI_EN, ...categoryMessages(CATEGORY_EN) }

    // -----------------------------------------------------------------------
    // Small helpers
    // -----------------------------------------------------------------------

    function formatBytes(value) {
      let bytes = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
      let unit = 0
      while (bytes >= 1024 && unit < BYTE_UNITS.length - 1) {
        bytes /= 1024
        unit += 1
      }
      if (unit === 0) return `${numberFormat.format(Math.round(bytes))} B`
      const digits = bytes >= 100 ? 0 : bytes >= 10 ? 1 : 2
      return `${bytes.toFixed(digits)} ${BYTE_UNITS[unit]}`
    }

    function formatCount(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      return numberFormat.format(Math.max(0, Math.round(value)))
    }

    function percentOf(disk) {
      if (!disk || !Number.isFinite(disk.total) || disk.total <= 0 || !Number.isFinite(disk.used)) {
        return null
      }
      return Math.min(100, Math.max(0, Math.round((disk.used / disk.total) * 100)))
    }

    function pathSummary(paths) {
      if (!Array.isArray(paths) || paths.length === 0) return ''
      if (paths.length <= 2) return paths.join('  ·  ')
      return `${paths.slice(0, 2).join('  ·  ')}  +${paths.length - 2}`
    }

    function isSelectable(category) {
      return Boolean(category) && category.exists === true && !category.error && Number(category.bytes) > 0
    }

    function describeError(error, t) {
      if (error && error.code === 'http') return t('error.http', { status: error.status ?? '?' })
      if (error && typeof error.code === 'string' && ERROR_KEYS[error.code]) {
        return t(ERROR_KEYS[error.code])
      }
      if (error && typeof error.message === 'string' && error.message.trim()) return error.message
      return t('error.unknown')
    }

    async function postJson(path, body) {
      let response
      try {
        response = await fetch(ROUTE + path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch {
        const error = new Error('connection')
        error.code = 'connection'
        throw error
      }
      if (response.status === 401 || response.status === 403) {
        const error = new Error('unauthorized')
        error.code = 'unauthorized'
        error.status = response.status
        throw error
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const error = new Error(
          payload && payload.error && typeof payload.error.message === 'string'
            ? payload.error.message
            : `HTTP ${response.status}`,
        )
        error.code = payload && payload.error && typeof payload.error.code === 'string' ? payload.error.code : 'http'
        error.status = response.status
        throw error
      }
      if (!payload || payload.ok !== true) {
        const error = new Error(payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : 'malformed')
        error.code = payload && payload.error && typeof payload.error.code === 'string' ? payload.error.code : 'malformed'
        throw error
      }
      return payload.value
    }

    // -----------------------------------------------------------------------
    // Styles
    // -----------------------------------------------------------------------

    const CSS = `
.dsc-root,.dsc-root *,.dsc-overlay,.dsc-overlay *{box-sizing:border-box}
.dsc-root{display:flex;flex-direction:column;gap:20px;width:100%;max-width:760px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:14px;line-height:1.5;color:var(--dsw-alias-label-primary);-webkit-font-smoothing:antialiased}
.dsc-head{display:flex;flex-direction:column;gap:6px}
.dsc-title{margin:0;font-size:22px;line-height:28px;font-weight:600;letter-spacing:-.01em}
.dsc-title:focus{outline:none}
.dsc-lede{margin:0;max-width:62ch;font-size:14px;line-height:21px;color:var(--dsw-alias-label-secondary)}
.dsc-hero{display:flex;flex-direction:column;gap:12px;padding:16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}
.dsc-hero-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dsc-hero-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsc-hero-title{margin:0;font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsc-hero-sub{margin:0;font-size:14px;line-height:21px;font-variant-numeric:tabular-nums}
.dsc-hero-badge{flex:none;padding:3px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsc-hero-badge[data-high="true"]{color:var(--dsw-alias-state-error-primary)}
.dsc-disk-track{height:6px;border-radius:999px;overflow:hidden;background:var(--dsw-alias-bg-layer-3)}
.dsc-disk-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width 240ms cubic-bezier(.4,0,.2,1)}
.dsc-disk-fill[data-high="true"]{background:var(--dsw-alias-state-error-primary)}
.dsc-notice{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1)}
.dsc-notice[data-tone="success"]{border-color:var(--dsw-alias-border-l1);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent);background:var(--dsw-alias-bg-layer-1);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,var(--dsw-alias-bg-layer-1))}
.dsc-notice[data-tone="warning"]{border-color:var(--dsw-alias-border-l1);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,transparent);background:var(--dsw-alias-bg-layer-1);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,var(--dsw-alias-bg-layer-1))}
.dsc-notice[data-tone="error"]{border-color:var(--dsw-alias-border-l1);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);background:var(--dsw-alias-bg-layer-1);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,var(--dsw-alias-bg-layer-1))}
.dsc-notice-head{display:flex;align-items:flex-start;gap:8px}
.dsc-notice-dot{flex:none;width:8px;height:8px;margin-top:6px;border-radius:50%;background:currentColor}
.dsc-notice[data-tone="success"] .dsc-notice-dot{color:var(--dsw-alias-state-success-primary)}
.dsc-notice[data-tone="warning"] .dsc-notice-dot{color:var(--dsw-alias-state-warn-primary)}
.dsc-notice[data-tone="error"] .dsc-notice-dot{color:var(--dsw-alias-state-error-primary)}
.dsc-notice-title{margin:0;font-size:13px;line-height:19px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsc-details{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsc-details summary{cursor:pointer;font-weight:500;border-radius:var(--dsw-radius-sm,6px)}
.dsc-details summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsc-details ul{margin:6px 0 0;padding-left:18px;word-break:break-word}
.dsc-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsc-tools-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:18px;font-weight:500;white-space:nowrap;cursor:pointer;touch-action:manipulation;transition:background-color 160ms cubic-bezier(.4,0,.2,1),border-color 160ms cubic-bezier(.4,0,.2,1),color 160ms cubic-bezier(.4,0,.2,1),transform 100ms cubic-bezier(.4,0,.2,1)}
@media (hover:hover){.dsc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.dsc-btn:active:not(:disabled){transform:scale(.98)}
.dsc-btn:disabled{opacity:.5;cursor:default}
.dsc-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsc-btn-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));border-color:transparent;color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base))}
@media (hover:hover){.dsc-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));opacity:.92}}
.dsc-btn-danger{background:var(--dsw-alias-bg-layer-2);border-color:transparent;color:var(--dsw-alias-state-error-primary)}
@media (hover:hover){.dsc-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}}
.dsc-refresh-icon{width:16px;height:16px;flex:none;transition:transform 600ms cubic-bezier(.4,0,.2,1)}
.dsc-refresh[data-spinning="true"] .dsc-refresh-icon{animation:dsc-spin 900ms linear infinite}
@keyframes dsc-spin{to{transform:rotate(360deg)}}
.dsc-groups{display:flex;flex-direction:column;gap:20px}
.dsc-group{display:flex;flex-direction:column;gap:8px}
.dsc-group-title{margin:0 0 0 4px;font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsc-rows{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.dsc-row{display:grid;grid-template-columns:20px minmax(0,1fr) auto;column-gap:12px;align-items:start;padding:14px 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1));cursor:pointer;transition:background-color 160ms cubic-bezier(.4,0,.2,1),border-color 160ms cubic-bezier(.4,0,.2,1)}
@media (hover:hover){.dsc-row:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dsc-row[data-disabled="true"]{cursor:default}
@media (hover:hover){.dsc-row[data-disabled="true"]:hover{background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}}
.dsc-row[data-disabled="true"] .dsc-name{color:var(--dsw-alias-label-secondary)}
.dsc-check{-webkit-appearance:none;appearance:none;position:relative;width:20px;height:20px;margin:1px 0 0;padding:0;flex:none;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;transition:background-color 160ms cubic-bezier(.4,0,.2,1),border-color 160ms cubic-bezier(.4,0,.2,1)}
.dsc-check:checked{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.dsc-check:checked::after{content:"";position:absolute;left:6px;top:2px;width:6px;height:10px;border:solid var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base));border-width:0 2px 2px 0;transform:rotate(45deg)}
.dsc-check:disabled{opacity:.5;cursor:default}
.dsc-check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsc-row-main{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsc-row-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dsc-name{font-size:14px;line-height:20px;font-weight:600}
.dsc-desc{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsc-path{margin-top:2px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsc-row-size{display:flex;flex-direction:column;align-items:flex-end;gap:2px;min-width:72px;text-align:right;font-variant-numeric:tabular-nums}
.dsc-size-value{font-size:14px;line-height:20px;font-weight:600}
.dsc-size-files{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.dsc-size-error{font-size:12px;line-height:17px;font-weight:500;color:var(--dsw-alias-state-error-primary)}
.dsc-tag{display:inline-flex;align-items:center;padding:2px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsc-tag[data-risk="caution"]{color:var(--dsw-alias-state-warn-primary)}
.dsc-tag[data-risk="danger"],.dsc-tag-error{color:var(--dsw-alias-state-error-primary)}
.dsc-tag-age{font-weight:500}
.dsc-actionbar{position:sticky;bottom:env(safe-area-inset-bottom,0px);z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:4px;padding:12px 16px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-bg-base);background:color-mix(in srgb,var(--dsw-alias-bg-base) 86%,transparent);-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%);box-shadow:var(--dsw-shadow-lv1)}
.dsc-action-summary{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsc-action-count{font-size:13px;line-height:18px;font-weight:600}
.dsc-action-bytes{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsc-footnotes{display:flex;flex-direction:column;gap:4px}
.dsc-footnote{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsc-loading{display:flex;flex-direction:column;gap:12px}
.dsc-loading-text{margin:0;font-size:13px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsc-skeleton{border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-2);animation:dsc-pulse 1.6s ease-in-out infinite}
.dsc-skeleton-hero{height:88px}
.dsc-skeleton-row{height:74px}
@keyframes dsc-pulse{0%,100%{opacity:1}50%{opacity:.45}}
.dsc-state{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:20px 16px;border:.5px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}
.dsc-state-error{border-style:solid;border-color:var(--dsw-alias-state-error-primary)}
.dsc-state-title{margin:0;font-size:14px;line-height:20px;font-weight:600}
.dsc-state-body{margin:0;font-size:13px;line-height:19px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dsc-overlay{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:max(24px,var(--dsh-frame-overlay-top,24px)) 24px}
.dsc-mask{position:absolute;inset:var(--dsh-frame-chrome-top,0px) 0 0;background:var(--dsw-alias-bg-mask-1);-webkit-backdrop-filter:var(--dsw-mask-blur,blur(4px));backdrop-filter:var(--dsw-mask-blur,blur(4px))}
.dsc-dialog{position:relative;z-index:1;display:flex;flex-direction:column;gap:16px;width:min(440px,100%);max-height:min(680px,calc(100vh - 48px));max-height:min(680px,calc(100dvh - 48px));overflow-y:auto;padding:22px 20px 18px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-2));box-shadow:var(--dsw-elevation-prominent,var(--dsw-shadow-lv1));outline:none}
.dsc-dialog-head{display:flex;flex-direction:column;gap:6px}
.dsc-dialog-title{margin:0;font-size:17px;line-height:24px;font-weight:600;letter-spacing:-.01em}
.dsc-dialog-desc{margin:0;font-size:13px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.dsc-confirm-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border-top:.5px solid var(--dsw-alias-border-l1);border-bottom:.5px solid var(--dsw-alias-border-l1)}
.dsc-confirm-item{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 2px;border-bottom:.5px solid var(--dsw-alias-border-l1);font-size:13px;line-height:19px}
.dsc-confirm-item:last-child{border-bottom:0}
.dsc-confirm-name{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.dsc-confirm-size{flex:none;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsc-confirm-total{margin:0;font-size:13px;line-height:19px;font-weight:600;font-variant-numeric:tabular-nums}
.dsc-confirm-warning{margin:0;padding:10px 12px;border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:18px;color:var(--dsw-alias-state-warn-primary)}
.dsc-progress{display:flex;flex-direction:column;gap:6px}
.dsc-progress-label{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:13px;line-height:19px;font-variant-numeric:tabular-nums}
.dsc-progress-track{height:6px;border-radius:999px;overflow:hidden;background:var(--dsw-alias-bg-layer-3)}
.dsc-progress-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width 180ms cubic-bezier(.4,0,.2,1)}
.dsc-dialog-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
@media (max-width:559px){
.dsc-title{font-size:20px;line-height:26px}
.dsc-hero{padding:14px}
.dsc-tools{align-items:flex-start}
.dsc-refresh{margin-left:auto}
.dsc-row{grid-template-columns:20px minmax(0,1fr);column-gap:10px;padding:12px}
.dsc-row-size{grid-column:2;flex-direction:row;align-items:baseline;gap:6px;min-width:0;text-align:left}
.dsc-actionbar{padding:10px 12px}
.dsc-action-summary{flex:1 1 100%}
.dsc-clear-cta{width:100%}
}
@media (max-width:759px){
.dsc-overlay{padding:12px;padding-bottom:calc(12px + env(safe-area-inset-bottom,0px));align-items:flex-end}
.dsc-dialog{width:100%;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px - env(safe-area-inset-bottom,0px));padding:20px 16px 16px}
.dsc-dialog-actions{flex-direction:column}
.dsc-dialog-actions .dsc-btn{width:100%;min-height:44px;font-size:15px}
}
@media (prefers-reduced-motion:reduce){
.dsc-btn,.dsc-check,.dsc-row,.dsc-refresh-icon,.dsc-disk-fill,.dsc-progress-fill{transition:none}
.dsc-btn:active:not(:disabled){transform:none}
.dsc-refresh[data-spinning="true"] .dsc-refresh-icon{animation:none}
.dsc-skeleton{animation:none}
}
@media (prefers-reduced-transparency:reduce){
.dsc-actionbar{background:var(--dsw-alias-bg-base);-webkit-backdrop-filter:none;backdrop-filter:none}
.dsc-mask{-webkit-backdrop-filter:none;backdrop-filter:none}
}
@media (prefers-contrast:more){
.dsc-row,.dsc-btn,.dsc-hero,.dsc-notice,.dsc-state{border-width:1px}
}
`

    // -----------------------------------------------------------------------
    // Component
    // -----------------------------------------------------------------------

    function StorageCleanerSection(props) {
      const t = props.t
      const [state, setState] = useState({
        status: 'loading',
        message: null,
        categories: [],
        disk: null,
      })
      const [selected, setSelected] = useState(null)
      const [scanning, setScanning] = useState(true)
      const [clearing, setClearing] = useState(null)
      const [confirmOpen, setConfirmOpen] = useState(false)
      const [notice, setNotice] = useState(null)

      const scanSeq = useRef(0)
      const aliveRef = useRef(true)
      const hasDataRef = useRef(false)
      const dialogRef = useRef(null)
      const cancelRef = useRef(null)
      const headingRef = useRef(null)
      const previousFocusRef = useRef(null)
      const dialogWasOpenRef = useRef(false)
      const clearingRef = useRef(null)
      clearingRef.current = clearing

      const categories = state.categories
      const selectableRows = useMemo(() => categories.filter(isSelectable), [categories])
      const chosen = useMemo(
        () => selectableRows.filter((category) => selected !== null && selected.has(category.id)),
        [selectableRows, selected],
      )
      const chosenBytes = useMemo(
        () => chosen.reduce((sum, category) => sum + (Number(category.bytes) || 0), 0),
        [chosen],
      )
      const busy = clearing !== null
      const locked = scanning || busy
      const allSelected = selectableRows.length > 0 && selectableRows.every((category) => selected !== null && selected.has(category.id))
      const canClear = chosen.length > 0 && !busy && !scanning && state.status === 'ready'
      const canRefresh = !busy && !scanning && state.status !== 'loading'
      const percent = percentOf(state.disk)
      const high = Boolean(state.disk && state.disk.total > 0 && state.disk.used / state.disk.total >= 0.9)

      async function runScan() {
        const seq = ++scanSeq.current
        setScanning(true)
        try {
          const value = await postJson('scan', {})
          if (seq !== scanSeq.current || !aliveRef.current) return null
          if (!value || !Array.isArray(value.categories)) {
            const error = new Error('malformed')
            error.code = 'malformed'
            throw error
          }
          hasDataRef.current = true
          setState({
            status: 'ready',
            message: null,
            categories: value.categories,
            disk: value.disk || null,
          })
          setSelected((previous) => {
            const next = new Set()
            for (const category of value.categories) {
              if (!isSelectable(category)) continue
              const choose = previous === null ? category.defaultSelected === true : previous.has(category.id)
              if (choose) next.add(category.id)
            }
            return next
          })
          return value
        } catch (error) {
          if (seq !== scanSeq.current || !aliveRef.current) return null
          const message = describeError(error, t)
          if (hasDataRef.current) {
            setNotice({ tone: 'error', title: t('noticeScanFailed'), details: [message] })
          } else {
            setState({ status: 'error', message, categories: [], disk: null })
          }
          return null
        } finally {
          if (seq === scanSeq.current && aliveRef.current) setScanning(false)
        }
      }

      useEffect(() => {
        aliveRef.current = true
        hasDataRef.current = false
        void runScan()
        return () => {
          aliveRef.current = false
          scanSeq.current += 1
        }
        // The initial scan runs once per mount.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      useEffect(() => {
        if (!confirmOpen) return
        dialogWasOpenRef.current = true
        const dialog = dialogRef.current
        const timer = window.setTimeout(() => {
          if (clearingRef.current) dialog?.focus()
          else (cancelRef.current ?? dialog)?.focus()
        }, 0)
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!clearingRef.current) setConfirmOpen(false)
            return
          }
          if (event.key !== 'Tab' || !dialog) return
          const focusables = Array.from(
            dialog.querySelectorAll(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((node) => {
            if (node === dialog) return false
            const rect = node.getBoundingClientRect()
            return rect.width > 0 && rect.height > 0
          })
          if (focusables.length === 0) {
            event.preventDefault()
            dialog.focus()
            return
          }
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          const active = document.activeElement
          if (event.shiftKey) {
            if (active === first || active === dialog || !dialog.contains(active)) {
              event.preventDefault()
              last.focus()
            }
          } else if (active === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          window.clearTimeout(timer)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [confirmOpen])

      useEffect(() => {
        if (confirmOpen && busy) dialogRef.current?.focus()
      }, [confirmOpen, busy])

      useEffect(() => {
        if (confirmOpen || busy || !dialogWasOpenRef.current) return
        dialogWasOpenRef.current = false
        const target = previousFocusRef.current
        if (
          target &&
          target !== document.body &&
          target.isConnected &&
          !target.disabled
        ) {
          target.focus()
        } else {
          headingRef.current?.focus()
        }
      }, [confirmOpen, busy])

      function toggle(id) {
        setSelected((previous) => {
          const next = new Set(previous ?? [])
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      function selectAll() {
        if (locked || selectableRows.length === 0 || allSelected) return
        setSelected(new Set(selectableRows.map((category) => category.id)))
      }

      function selectNone() {
        if (locked || chosen.length === 0) return
        setSelected(new Set())
      }

      function refresh() {
        if (!canRefresh) return
        setNotice(null)
        void runScan()
      }

      function retry() {
        setNotice(null)
        setState({ status: 'loading', message: null, categories: [], disk: null })
        setSelected(null)
        hasDataRef.current = false
        void runScan()
      }

      function openConfirm() {
        if (!canClear) return
        previousFocusRef.current = typeof document !== 'undefined' ? document.activeElement : null
        setNotice(null)
        setConfirmOpen(true)
      }

      async function performClear() {
        if (!canClear) return
        const ids = chosen.map((category) => category.id)
        const bytesBefore = new Map(chosen.map((category) => [category.id, Number(category.bytes) || 0]))
        setClearing({ done: 0, total: ids.length })
        const results = []
        let done = 0
        for (const id of ids) {
          try {
            const value = await postJson('clear', { ids: [id] })
            const result = value && Array.isArray(value.results) && value.results[0]
            if (!result || result.id !== id) {
              const error = new Error('malformed')
              error.code = 'malformed'
              throw error
            }
            results.push(result)
          } catch (error) {
            results.push({ id, ok: false, error: describeError(error, t) })
          }
          done += 1
          if (aliveRef.current) setClearing({ done, total: ids.length })
        }
        if (!aliveRef.current) return
        const failed = results.filter((result) => !result.ok)
        const succeeded = results.filter((result) => result.ok)
        const approxFreed = succeeded.reduce((sum, result) => sum + (bytesBefore.get(result.id) || 0), 0)
        if (failed.length === 0) {
          setNotice({ tone: 'success', title: t('noticeCleared', { size: formatBytes(approxFreed) }) })
        } else if (succeeded.length === 0) {
          setNotice({
            tone: 'error',
            title: t('noticeClearAllFailed', { count: failed.length }),
            details: failureDetails(failed, t),
          })
        } else {
          setNotice({
            tone: 'warning',
            title: t('noticeClearPartial', {
              count: failed.length,
              size: formatBytes(approxFreed),
            }),
            details: failureDetails(failed, t),
          })
        }
        setClearing(null)
        setConfirmOpen(false)
        void runScan()
      }

      function failureDetails(failed, translate) {
        const lines = failed.map((result) => {
          const name = translate(`cat.${result.id}.name`)
          const message = result.error ? String(result.error) : translate('error.unknown')
          return `${name}: ${message}`
        })
        const details = lines.slice(0, 4)
        if (lines.length > 4) details.push(translate('noticeMore', { count: lines.length - 4 }))
        return details
      }

      function renderRiskTag(category) {
        if (!category.risk || category.risk === 'safe') return null
        return h('span', { className: 'dsc-tag', 'data-risk': category.risk }, t(`risk.${category.risk}`))
      }

      function renderRow(category) {
        const selectable = isSelectable(category)
        const disabled = locked || !selectable
        const checked = selectable && selected !== null && selected.has(category.id)
        const paths = Array.isArray(category.displayPaths) ? category.displayPaths : []
        const pathText = pathSummary(paths)
        return h(
          'li',
          { key: category.id },
          h(
            'label',
            { className: 'dsc-row', 'data-disabled': disabled ? 'true' : 'false' },
            h('input', {
              type: 'checkbox',
              className: 'dsc-check',
              checked,
              disabled,
              onChange: () => toggle(category.id),
            }),
            h(
              'span',
              { className: 'dsc-row-main' },
              h(
                'span',
                { className: 'dsc-row-top' },
                h('span', { className: 'dsc-name' }, t(`cat.${category.id}.name`)),
                renderRiskTag(category),
                category.ageDays
                  ? h('span', { className: 'dsc-tag dsc-tag-age' }, t('ageTag', { days: category.ageDays }))
                  : null,
                category.error
                  ? h('span', { className: 'dsc-tag dsc-tag-error', title: category.error }, t('unreadable'))
                  : null,
              ),
              h('span', { className: 'dsc-desc' }, t(`cat.${category.id}.desc`)),
              pathText ? h('span', { className: 'dsc-path', title: paths.join('\n') }, pathText) : null,
            ),
            h(
              'span',
              { className: 'dsc-row-size' },
              category.error
                ? h('span', { className: 'dsc-size-error' }, t('unreadable'))
                : h(
                    React.Fragment,
                    null,
                    h('span', { className: 'dsc-size-value' }, formatBytes(category.bytes)),
                    Number(category.files) > 0
                      ? h(
                          'span',
                          { className: 'dsc-size-files' },
                          t('files', { count: formatCount(category.files) }),
                        )
                      : null,
                  ),
            ),
          ),
        )
      }

      const visible = categories.filter(
        (category) => category.error || (category.exists === true && Number(category.bytes) > 0),
      )
      const groupKeys = []
      for (const category of visible) {
        if (!groupKeys.includes(category.group)) groupKeys.push(category.group)
      }
      groupKeys.sort((left, right) => (GROUP_ORDER[left] ?? 99) - (GROUP_ORDER[right] ?? 99))
      const groups = groupKeys.map((group) =>
        h(
          'div',
          { className: 'dsc-group', key: group },
          h('h3', { className: 'dsc-group-title' }, t(`group.${group}`)),
          h(
            'ul',
            { className: 'dsc-rows' },
            visible
              .filter((category) => category.group === group)
              .sort((left, right) => (Number(right.bytes) || 0) - (Number(left.bytes) || 0))
              .map((category) => renderRow(category)),
          ),
        ),
      )

      const head = h(
        'header',
        { className: 'dsc-head' },
        h('h2', { className: 'dsc-title', ref: headingRef, tabIndex: -1 }, t('title')),
        h('p', { className: 'dsc-lede' }, t('lede')),
      )

      let body
      if (state.status === 'loading') {
        body = h(
          'div',
          { className: 'dsc-loading', role: 'status' },
          h('p', { className: 'dsc-loading-text' }, t('loading')),
          h('div', { className: 'dsc-skeleton dsc-skeleton-hero', 'aria-hidden': 'true' }),
          h('div', { className: 'dsc-skeleton dsc-skeleton-row', 'aria-hidden': 'true' }),
          h('div', { className: 'dsc-skeleton dsc-skeleton-row', 'aria-hidden': 'true' }),
          h('div', { className: 'dsc-skeleton dsc-skeleton-row', 'aria-hidden': 'true' }),
        )
      } else if (state.status === 'error') {
        body = h(
          'div',
          { className: 'dsc-state dsc-state-error', role: 'alert' },
          h('p', { className: 'dsc-state-title' }, t('errorTitle')),
          h('p', { className: 'dsc-state-body' }, state.message || t('errorUnknown')),
          h('button', { type: 'button', className: 'dsc-btn dsc-btn-primary', onClick: retry }, t('retry')),
        )
      } else {
        const diskCard = h(
          'section',
          { className: 'dsc-hero', 'aria-label': t('diskTitle') },
          h(
            'div',
            { className: 'dsc-hero-head' },
            h(
              'div',
              { className: 'dsc-hero-copy' },
              h('h3', { className: 'dsc-hero-title' }, t('diskTitle')),
              h(
                'p',
                { className: 'dsc-hero-sub' },
                state.disk
                  ? t('diskUsed', {
                      used: formatBytes(state.disk.used),
                      total: formatBytes(state.disk.total),
                      free: formatBytes(state.disk.free),
                    })
                  : t('diskUnknown'),
              ),
            ),
            percent === null
              ? null
              : h(
                  'span',
                  { className: 'dsc-hero-badge', 'data-high': high ? 'true' : 'false' },
                  t('diskPercent', { percent }),
                ),
          ),
          percent === null
            ? null
            : h(
                'div',
                {
                  className: 'dsc-disk-track',
                  role: 'progressbar',
                  'aria-valuemin': 0,
                  'aria-valuemax': 100,
                  'aria-valuenow': percent,
                  'aria-label': t('diskAria'),
                },
                h('div', {
                  className: 'dsc-disk-fill',
                  'data-high': high ? 'true' : 'false',
                  style: { width: `${percent}%` },
                }),
              ),
        )

        const noticeView = notice
          ? h(
              'div',
              {
                className: 'dsc-notice',
                'data-tone': notice.tone,
                role: notice.tone === 'success' ? 'status' : 'alert',
              },
              h(
                'div',
                { className: 'dsc-notice-head' },
                h('span', { className: 'dsc-notice-dot', 'aria-hidden': 'true' }),
                h('p', { className: 'dsc-notice-title' }, notice.title),
              ),
              Array.isArray(notice.details) && notice.details.length > 0
                ? h(
                    'details',
                    { className: 'dsc-details' },
                    h('summary', null, t('noticeDetails')),
                    h(
                      'ul',
                      null,
                      notice.details.map((line, index) => h('li', { key: index }, line)),
                    ),
                  )
                : null,
            )
          : null

        const toolbar = h(
          'div',
          { className: 'dsc-tools', role: 'group', 'aria-label': t('toolsLabel') },
          h(
            'div',
            { className: 'dsc-tools-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsc-btn',
                disabled: locked || selectableRows.length === 0 || allSelected,
                onClick: selectAll,
              },
              t('selectAll'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsc-btn',
                disabled: locked || chosen.length === 0,
                onClick: selectNone,
              },
              t('selectNone'),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsc-btn dsc-refresh',
              'data-spinning': scanning ? 'true' : 'false',
              disabled: !canRefresh,
              onClick: refresh,
            },
            h(
              'svg',
              {
                className: 'dsc-refresh-icon',
                viewBox: '0 0 16 16',
                width: 16,
                height: 16,
                'aria-hidden': 'true',
                focusable: 'false',
              },
              h('path', {
                d: 'M13.5 8a5.5 5.5 0 1 1-1.6-3.9',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.5,
                strokeLinecap: 'round',
              }),
              h('path', {
                d: 'M13.5 2.5v3.2h-3.2',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.5,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              }),
            ),
            scanning ? t('refreshing') : t('refresh'),
          ),
        )

        const content =
          visible.length === 0 && !scanning
            ? h(
                'div',
                { className: 'dsc-state', role: 'status' },
                h('p', { className: 'dsc-state-title' }, t('emptyTitle')),
                h('p', { className: 'dsc-state-body' }, t('emptyBody')),
              )
            : h('div', { className: 'dsc-groups' }, groups)

        const actionBar =
          selectableRows.length > 0
            ? h(
                'div',
                { className: 'dsc-actionbar' },
                h(
                  'div',
                  { className: 'dsc-action-summary' },
                  h(
                    'span',
                    { className: 'dsc-action-count' },
                    t('selectedCount', { count: chosen.length }),
                  ),
                  h(
                    'span',
                    { className: 'dsc-action-bytes' },
                    t('approxFree', { size: formatBytes(chosenBytes) }),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsc-btn dsc-btn-primary dsc-clear-cta',
                    disabled: !canClear,
                    onClick: openConfirm,
                  },
                  t('clear'),
                ),
              )
            : null

        const footnotes = h(
          'div',
          { className: 'dsc-footnotes' },
          h('p', { className: 'dsc-footnote' }, t('footnoteOne')),
          h('p', { className: 'dsc-footnote' }, t('footnoteTwo')),
        )

        body = h(React.Fragment, null, diskCard, noticeView, toolbar, content, actionBar, footnotes)
      }

      const hasRisk = chosen.some((category) => category.risk !== 'safe')
      const dialog = confirmOpen
        ? ReactDOM.createPortal(
            h(
              'div',
              {
                className: 'dsc-overlay',
                onClick: () => {
                  if (!busy) setConfirmOpen(false)
                },
              },
              h('div', { className: 'dsc-mask', 'aria-hidden': 'true' }),
              h(
                'div',
                {
                  ref: dialogRef,
                  className: 'dsc-dialog',
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-labelledby': 'dsc-dialog-title',
                  'aria-describedby': 'dsc-dialog-desc',
                  'aria-busy': busy ? 'true' : 'false',
                  tabIndex: -1,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'dsc-dialog-head' },
                  h('h2', { id: 'dsc-dialog-title', className: 'dsc-dialog-title' }, t('dialogTitle')),
                  h('p', { id: 'dsc-dialog-desc', className: 'dsc-dialog-desc' }, t('dialogDesc')),
                ),
                h(
                  'ul',
                  { className: 'dsc-confirm-list' },
                  chosen.map((category) =>
                    h(
                      'li',
                      { key: category.id, className: 'dsc-confirm-item' },
                      h(
                        'span',
                        { className: 'dsc-confirm-name' },
                        t(`cat.${category.id}.name`),
                        renderRiskTag(category),
                      ),
                      h(
                        'span',
                        { className: 'dsc-confirm-size' },
                        formatBytes(category.bytes),
                      ),
                    ),
                  ),
                ),
                h(
                  'p',
                  { className: 'dsc-confirm-total' },
                  t('dialogTotal', {
                    count: chosen.length,
                    size: formatBytes(chosenBytes),
                  }),
                ),
                hasRisk
                  ? h('p', { className: 'dsc-confirm-warning' }, t('dialogRisk'))
                  : null,
                clearing
                  ? h(
                      'div',
                      { className: 'dsc-progress' },
                      h(
                        'div',
                        { className: 'dsc-progress-label' },
                        h(
                          'span',
                          null,
                          t('dialogClearing', {
                            done: clearing.done,
                            total: clearing.total,
                          }),
                        ),
                        h(
                          'span',
                          null,
                          `${Math.round(
                            (clearing.total > 0 ? clearing.done / clearing.total : 0) * 100,
                          )}%`,
                        ),
                      ),
                      h(
                        'div',
                        {
                          className: 'dsc-progress-track',
                          role: 'progressbar',
                          'aria-valuemin': 0,
                          'aria-valuemax': clearing.total,
                          'aria-valuenow': clearing.done,
                          'aria-label': t('dialogClearingLabel'),
                        },
                        h('div', {
                          className: 'dsc-progress-fill',
                          style: {
                            width: `${
                              clearing.total > 0
                                ? (clearing.done / clearing.total) * 100
                                : 0
                            }%`,
                          },
                        }),
                      ),
                    )
                  : h(
                      'div',
                      { className: 'dsc-dialog-actions' },
                      h(
                        'button',
                        {
                          ref: cancelRef,
                          type: 'button',
                          className: 'dsc-btn',
                          onClick: () => setConfirmOpen(false),
                        },
                        t('dialogCancel'),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsc-btn dsc-btn-danger',
                          onClick: () => {
                            void performClear()
                          },
                        },
                        t('dialogConfirm'),
                      ),
                    ),
              ),
            ),
            document.body,
          )
        : null

      return h(
        'section',
        {
          className: 'dsc-root',
          'aria-busy': scanning ? 'true' : 'false',
          'aria-label': t('title'),
        },
        head,
        body,
        dialog,
      )
    }

    // -----------------------------------------------------------------------
    // Plugin registration
    // -----------------------------------------------------------------------

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'storage-cleaner: dictionaries')
      const t = ctx.locale.bind(NS)

      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-dsh-plugin', 'dsh-storage-cleaner')
        style.textContent = CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'storage-cleaner: styles')

      ctx.slots.inject('settings.section', function* () {
        yield ctx.slots.register(
          {
            name: 'settings.section',
            id: 'storage-cleaner',
            order: 45,
            label: () => t('nav'),
            inject: () => ({ t }),
          },
          StorageCleanerSection,
        )
      })
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})
