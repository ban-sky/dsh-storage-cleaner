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
      'bad-request': 'errorBadRequest',
      'unknown-category': 'errorUnknownCategory',
      'scan-failed': 'errorScanFailed',
      'clear-failed': 'errorClearFailed',
      refused: 'errorRefused',
      'outside-root': 'errorOutsideRoot',
      aborted: 'errorAborted',
      unauthorized: 'errorUnauthorized',
      malformed: 'errorMalformed',
      connection: 'errorConnection',
      'settings-failed': 'errorSettingsFailed',
      'trash-failed': 'errorTrashFailed',
      'history-failed': 'errorHistoryFailed',
      'restore-conflict': 'errorRestoreConflict',
    }

    // -----------------------------------------------------------------------
    // Locale dictionaries
    // -----------------------------------------------------------------------

    const CATEGORY_ZH_EXTRA = {
      'dsh-temp': ['DSH 临时文件', '临时文件，只清理超过设定天数的内容。'],
      'dsh-logs': ['DSH 旧日志', '启动日志和插件管理器旧日志，只清理超过设定天数的内容。'],
      'bun-cache': ['Bun 下载缓存', 'Bun 已下载的包缓存，可重新下载。'],
      'yarn-cache': ['Yarn 缓存', 'Yarn 已下载的包缓存，可重新下载。'],
      'cargo-cache': ['Cargo 包缓存', 'Cargo 的 registry 与 git 依赖缓存，可重新下载或检出。'],
      'gradle-cache': ['Gradle 缓存', 'Gradle 依赖与 wrapper 分发包缓存，可重新下载。'],
      'go-cache': ['Go 缓存', 'Go 模块与构建缓存，可重新下载或重新编译。'],
      'pip-cache': ['pip 缓存', 'pip 已下载的 wheel 与 HTTP 缓存，可重新下载。'],
      'conda-cache': ['Conda 包缓存', 'Conda / Mamba 已下载的包缓存，可重新下载。'],
      'maven-repo': ['Maven 本地仓库', '本地 Maven 仓库可能被项目引用，清理后需重新下载依赖。'],
    }

    const CATEGORY_EN_EXTRA = {
      'dsh-temp': ['DSH temporary files', 'Temporary files, removing only content older than the configured age.'],
      'dsh-logs': ['DSH old logs', 'Startup and plugin-manager logs, removing only content older than the configured age.'],
      'bun-cache': ['Bun download cache', 'Packages downloaded by Bun; downloaded again as needed.'],
      'yarn-cache': ['Yarn cache', 'Packages downloaded by Yarn; downloaded again as needed.'],
      'cargo-cache': ['Cargo package cache', 'Cargo registry and git dependency caches; re-downloaded or checked out again as needed.'],
      'gradle-cache': ['Gradle cache', 'Gradle dependency and wrapper distribution caches; downloaded again as needed.'],
      'go-cache': ['Go cache', 'Go module and build caches; re-downloaded or rebuilt as needed.'],
      'pip-cache': ['pip cache', 'Wheels and HTTP cache downloaded by pip; downloaded again as needed.'],
      'conda-cache': ['Conda package cache', 'Packages downloaded by Conda / Mamba; downloaded again as needed.'],
      'maven-repo': ['Maven local repository', 'The local Maven repository may be referenced by projects; dependencies must be downloaded again after cleaning.'],
    }

    const UI_ZH_EXTRA = {
      tabsLabel: '存储清理分区',
      tabClean: '清理',
      tabTrash: '回收站',
      tabHistory: '历史',
      tabSettings: '设置',
      searchLabel: '搜索缓存',
      searchPlaceholder: '搜索名称或路径…',
      sortLabel: '排序方式',
      sortSize: '按占用从大到小',
      sortName: '按名称',
      selectSafe: '全选安全项',
      noMatchesTitle: '没有匹配项',
      noMatchesBody: '换一个关键词，或清空搜索后查看全部内容。',
      groupSummary: '{count} 项 · {size}',
      cancelScan: '取消统计',
      cancelClear: '取消清理',
      noticeCancelled: '已取消当前操作。',
      noticeCancelledProgress: '清理已取消，已完成 {done}/{total} 项。',
      noticeSkipped: '已清理并释放约 {size}，但有 {count} 个占用中的文件被跳过。',
      skippedSummary: '{count} 个文件被跳过（可能正被占用或权限不足）',
      movedSummary: '另有 {size} 已移入回收站',
      dryRunLabel: '仅预览，不执行清理',
      dryRunHint: '预览会计算并显示预计释放的空间，但不会删除任何文件。',
      dialogConfirmPreview: '开始预览',
      dialogRiskTrash: '谨慎项会先移入回收站，保留 {days} 天后自动清除，可在回收站恢复。',
      noticePreview: '预计可释放约 {size}（未执行清理）。',
      noticePreviewMoved: '预计可释放约 {size}，并另有 {moved} 移入回收站（未执行清理）。',
      noticeClearedMoved: '已清理所选内容：释放约 {size}，另有 {moved} 已移入回收站。',
      trashTitle: '回收站',
      trashDesc: '谨慎项清理后的文件会暂存在这里，保留 {days} 天，可在过期前恢复。',
      trashRefresh: '刷新',
      trashLoading: '正在读取回收站…',
      trashEmptyTitle: '回收站为空',
      trashEmptyBody: '从谨慎项清理的文件会出现在这里。',
      trashRestore: '恢复',
      trashRestoring: '恢复中…',
      trashRestored: '已恢复 {count} 个条目。',
      trashRestorePartial: '恢复了部分内容，但 {count} 个条目未能恢复。',
      trashEmptyAll: '清空回收站',
      trashEmptyConfirm: '确定清空回收站吗？其中的文件将无法恢复。',
      trashEmptyDone: '已清空回收站（{count} 个条目）。',
      trashCreatedAt: '创建于 {date}',
      trashExpires: '保留至 {date}',
      trashFailed: '回收站操作失败',
      historyTitle: '清理历史',
      historyLoading: '正在读取清理历史…',
      historyDesc: '最近的手动与自动清理记录，以及累计释放的空间。',
      historyRuns: '清理次数',
      historyReclaimed: '累计释放',
      historyMoved: '累计移入回收站',
      historyLastRun: '最近一次：{date}',
      historyEmptyTitle: '还没有清理记录',
      historyEmptyBody: '完成一次清理后，会在这里显示记录。',
      historyManual: '手动',
      historyAuto: '自动',
      historySkipped: '跳过 {count} 个文件',
      historyClear: '清除历史',
      historyClearConfirm: '确定清除所有清理历史吗？',
      historyClearing: '清除中…',
      historyCleared: '已清除清理历史。',
      historyLoadFailed: '读取清理历史失败',
      settingsTitle: '清理设置',
      settingsDesc: '配置排除路径、保留时间、占用文件重试和自动清理规则。',
      settingsExclude: '排除路径',
      settingsExcludeHint: '每行一个路径，支持 ~。命中的路径会被所有清理跳过；谨慎项也要遵守。',
      settingsAge: '旧文件保留天数',
      settingsAgeHint: '只清理早于这个天数的临时文件、日志（1–3650 天）。',
      settingsLockRetries: '占用文件重试次数',
      settingsLockRetriesHint: '遇到被占用的文件时，额外重试的次数（0–10 次）。',
      settingsTrashCaution: '谨慎项先移入回收站',
      settingsTrashCautionHint: '开启后，谨慎项清理会先移动到回收站，而不是直接删除。',
      settingsTrashRetention: '回收站保留天数',
      settingsTrashRetentionHint: '进入回收站的文件，超过这个天数后自动清除（1–365 天）。',
      settingsHistoryLimit: '历史记录条数',
      settingsHistoryLimitHint: '最多保留多少条清理历史（5–500 条）。',
      settingsAuto: '自动清理',
      settingsAutoToggle: '启用自动清理',
      settingsAutoToggleHint: '后台按设置间隔检查；仅当磁盘使用率达到阈值时，清理足够大的安全类别。',
      settingsThreshold: '磁盘使用率阈值（%）',
      settingsThresholdHint: '磁盘使用率达到该百分比才触发自动清理（0–100）。',
      settingsInterval: '检查间隔（分钟）',
      settingsIntervalHint: '两次自动清理检查的最小间隔（5–10080 分钟）。',
      settingsMinMB: '最小清理大小（MB）',
      settingsMinMBHint: '只自动清理大于等于该大小的安全类别（0–1048576）。',
      settingsSave: '保存设置',
      settingsSaving: '保存中…',
      settingsSaved: '设置已保存。',
      settingsInvalid: '设置无效',
      settingsInvalidRange: '{field}：请输入 {min} 到 {max} 之间的数值。',
      settingsLoadFailed: '读取设置失败',
      settingsRetry: '重试',
      settingsLoading: '正在读取设置…',
      settingsErrorSave: '保存设置失败',
      errorSettingsFailed: '读取或保存设置失败。',
      errorTrashFailed: '回收站操作失败。',
      errorHistoryFailed: '读取清理历史失败。',
      errorRestoreConflict: '目标位置已经存在同名文件。',
    }

    const UI_EN_EXTRA = {
      tabsLabel: 'Storage cleanup sections',
      tabClean: 'Clean',
      tabTrash: 'Recycle bin',
      tabHistory: 'History',
      tabSettings: 'Settings',
      searchLabel: 'Search caches',
      searchPlaceholder: 'Search name or path…',
      sortLabel: 'Sort by',
      sortSize: 'Largest first',
      sortName: 'Name',
      selectSafe: 'Select safe items',
      noMatchesTitle: 'No matches',
      noMatchesBody: 'Try another keyword or clear the search to see everything.',
      groupSummary: '{count} items · {size}',
      cancelScan: 'Cancel scan',
      cancelClear: 'Cancel cleanup',
      noticeCancelled: 'The current operation was cancelled.',
      noticeCancelledProgress: 'Cleanup cancelled; {done}/{total} items finished.',
      noticeSkipped: 'Freed about {size}, but skipped {count} files that were in use.',
      skippedSummary: '{count} files skipped (in use or permission denied)',
      movedSummary: '{size} moved to the recycle bin',
      dryRunLabel: 'Preview only, do not clean',
      dryRunHint: 'Preview measures and shows how much space would be freed without deleting anything.',
      dialogConfirmPreview: 'Start preview',
      dialogRiskTrash: 'Caution items are moved to the recycle bin first and kept for {days} days; you can restore them there.',
      noticePreview: 'Would free about {size} (nothing was deleted).',
      noticePreviewMoved: 'Would free about {size} and move {moved} to the recycle bin (nothing was deleted).',
      noticeClearedMoved: 'Cleaned the selected items: freed about {size} and moved {moved} to the recycle bin.',
      trashTitle: 'Recycle bin',
      trashDesc: 'Files from cleanup of caution items are kept here for {days} days and can be restored before they expire.',
      trashRefresh: 'Refresh',
      trashLoading: 'Loading recycle bin…',
      trashEmptyTitle: 'Recycle bin is empty',
      trashEmptyBody: 'Files removed from caution items will appear here.',
      trashRestore: 'Restore',
      trashRestoring: 'Restoring…',
      trashRestored: 'Restored {count} entries.',
      trashRestorePartial: 'Restored some entries, but {count} could not be restored.',
      trashEmptyAll: 'Empty recycle bin',
      trashEmptyConfirm: 'Empty the recycle bin? These files cannot be restored afterwards.',
      trashEmptyDone: 'Emptied the recycle bin ({count} entries).',
      trashCreatedAt: 'Created {date}',
      trashExpires: 'Kept until {date}',
      trashFailed: 'Recycle bin operation failed',
      historyTitle: 'Cleanup history',
      historyLoading: 'Loading cleanup history…',
      historyDesc: 'Recent manual and automatic cleanups, and how much space has been freed.',
      historyRuns: 'Cleanups',
      historyReclaimed: 'Total freed',
      historyMoved: 'Moved to recycle bin',
      historyLastRun: 'Last run: {date}',
      historyEmptyTitle: 'No cleanup history yet',
      historyEmptyBody: 'Records appear here after a cleanup finishes.',
      historyManual: 'Manual',
      historyAuto: 'Automatic',
      historySkipped: '{count} files skipped',
      historyClear: 'Clear history',
      historyClearConfirm: 'Clear all cleanup history?',
      historyClearing: 'Clearing…',
      historyCleared: 'Cleared cleanup history.',
      historyLoadFailed: 'Could not load cleanup history',
      settingsTitle: 'Cleanup settings',
      settingsDesc: 'Configure excluded paths, retention, retries for lockfiles, and automatic cleanup rules.',
      settingsExclude: 'Excluded paths',
      settingsExcludeHint: 'One path per line; ~ is supported. Matching paths are skipped by every cleanup, including caution items.',
      settingsAge: 'Keep old files for (days)',
      settingsAgeHint: 'Only temporary files and logs older than this are removed (1–3650 days).',
      settingsLockRetries: 'Retries for files in use',
      settingsLockRetriesHint: 'Extra attempts when a file is busy (0–10).',
      settingsTrashCaution: 'Move caution items to the recycle bin first',
      settingsTrashCautionHint: 'When on, caution cleanup moves files to the recycle bin instead of deleting them directly.',
      settingsTrashRetention: 'Recycle bin retention (days)',
      settingsTrashRetentionHint: 'Recycle-bin files older than this are removed automatically (1–365 days).',
      settingsHistoryLimit: 'History entries',
      settingsHistoryLimitHint: 'How many cleanup records to keep (5–500).',
      settingsAuto: 'Automatic cleanup',
      settingsAutoToggle: 'Enable automatic cleanup',
      settingsAutoToggleHint: 'Checks in the background at the chosen interval; only runs when disk usage reaches the threshold and cleans safe categories above the minimum size.',
      settingsThreshold: 'Disk usage threshold (%)',
      settingsThresholdHint: 'Trigger automatic cleanup when disk usage reaches this percentage (0–100).',
      settingsInterval: 'Check interval (minutes)',
      settingsIntervalHint: 'Minimum time between automatic cleanup checks (5–10080 minutes).',
      settingsMinMB: 'Minimum category size (MB)',
      settingsMinMBHint: 'Only automatically clean safe categories at least this large (0–1048576).',
      settingsSave: 'Save settings',
      settingsSaving: 'Saving…',
      settingsSaved: 'Settings saved.',
      settingsInvalid: 'Invalid settings',
      settingsInvalidRange: '{field}: enter a value between {min} and {max}.',
      settingsLoadFailed: 'Could not load settings',
      settingsRetry: 'Try again',
      settingsLoading: 'Loading settings…',
      settingsErrorSave: 'Could not save settings',
      errorSettingsFailed: 'Could not read or save settings.',
      errorTrashFailed: 'Recycle bin operation failed.',
      errorHistoryFailed: 'Could not load cleanup history.',
      errorRestoreConflict: 'A file already exists at the destination.',
    }

    const CSS_EXTRA = `
.dsc-tabs{display:flex;gap:4px;padding:4px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-2);overflow-x:auto}
.dsc-tab{flex:1 1 auto;min-height:44px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,10px);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;line-height:18px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background-color 160ms cubic-bezier(.4,0,.2,1),color 160ms cubic-bezier(.4,0,.2,1)}
@media (hover:hover){.dsc-tab:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}}
.dsc-tab[aria-selected="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-shadow-lv1)}
.dsc-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsc-panel{display:flex;flex-direction:column;gap:16px;min-width:0}
.dsc-panel-head{display:flex;flex-direction:column;gap:4px}
.dsc-panel-title{margin:0;font-size:17px;line-height:24px;font-weight:600;letter-spacing:-.01em}
.dsc-panel-desc{margin:0;font-size:13px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.dsc-panel-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsc-tools-filter{display:flex;align-items:center;gap:8px;flex:1 1 320px;min-width:0;flex-wrap:wrap}
.dsc-search,.dsc-select,.dsc-input{min-height:44px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:18px}
.dsc-search{flex:1 1 180px;min-width:0}
.dsc-select{flex:none}
.dsc-textarea{width:100%;min-height:96px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:18px;resize:vertical}
.dsc-search:focus-visible,.dsc-select:focus-visible,.dsc-input:focus-visible,.dsc-textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsc-search::placeholder,.dsc-input::placeholder,.dsc-textarea::placeholder{color:var(--dsw-alias-label-tertiary)}
.dsc-group-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 4px}
.dsc-group-head .dsc-group-title{margin:0}
.dsc-group-summary{font-size:12px;line-height:17px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsc-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}
.dsc-item-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsc-item-copy{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 220px}
.dsc-item-title{font-size:14px;line-height:20px;font-weight:600}
.dsc-item-meta,.dsc-item-dates{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsc-list{display:flex;flex-direction:column;gap:8px}
.dsc-inline-confirm{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border:.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-2);font-size:13px;line-height:19px}
.dsc-inline-actions{display:flex;gap:8px;flex-wrap:wrap}
.dsc-stat-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.dsc-stat-card{display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}
.dsc-stat-label{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.dsc-stat-value{font-size:16px;line-height:22px;font-weight:600;font-variant-numeric:tabular-nums}
.dsc-settings-form{display:flex;flex-direction:column;gap:16px}
.dsc-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsc-field-label{font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsc-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsc-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.dsc-form-grid .dsc-input{width:100%}
.dsc-toggle{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1);cursor:pointer}
.dsc-toggle .dsc-check{margin-top:2px;cursor:pointer}
.dsc-toggle-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsc-toggle-copy .dsc-field-label{cursor:pointer}
.dsc-dialog-check{background:transparent}
.dsc-fieldset{display:flex;flex-direction:column;gap:12px;margin:0;padding:14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px)}
.dsc-fieldset-legend{padding:0 6px;font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsc-form-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
@media (max-width:640px){
.dsc-form-grid,.dsc-stat-grid{grid-template-columns:minmax(0,1fr)}
.dsc-dialog-check{margin-top:-4px}
}
.dsc-dryrun{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 4px;font-size:13px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}
.dsc-dryrun .dsc-check{margin:0;cursor:pointer}
@media (max-width:559px){
.dsc-tab{flex:1 0 auto}
.dsc-tools-filter{flex-basis:100%}
.dsc-search{flex-basis:100%}
.dsc-select{flex:1}
.dsc-panel-actions .dsc-btn{flex:1 1 auto}
}
@media (prefers-reduced-motion:reduce){
.dsc-tab{transition:none}
}
@media (prefers-contrast:more){
.dsc-tabs,.dsc-card,.dsc-toggle,.dsc-fieldset,.dsc-inline-confirm,.dsc-search,.dsc-select,.dsc-input,.dsc-textarea,.dsc-stat-card{border-width:1px}
}
`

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

    Object.assign(CATEGORY_ZH, CATEGORY_ZH_EXTRA)
    Object.assign(CATEGORY_EN, CATEGORY_EN_EXTRA)
    Object.assign(UI_ZH, UI_ZH_EXTRA)
    Object.assign(UI_EN, UI_EN_EXTRA)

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
      if (error && error.code === 'http') return t('errorHttp', { status: error.status ?? '?' })
      if (error && typeof error.code === 'string' && ERROR_KEYS[error.code]) {
        return t(ERROR_KEYS[error.code])
      }
      if (error && typeof error.message === 'string' && error.message.trim()) return error.message
      return t('errorUnknown')
    }

    async function postJson(path, body, signal) {
      let response
      try {
        response = await fetch(ROUTE + path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        })
      } catch (cause) {
        if (cause && (cause.name === 'AbortError' || cause.code === 'aborted')) {
          const error = new Error('aborted')
          error.code = 'aborted'
          throw error
        }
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
        const error = new Error(
          payload && payload.error && typeof payload.error.message === 'string'
            ? payload.error.message
            : 'malformed',
        )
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

    function isAbortError(error) {
      return Boolean(error) && (error.name === 'AbortError' || error.code === 'aborted')
    }

    function throwIfAborted(signal) {
      if (signal?.aborted) {
        const error = new Error('cancelled')
        error.name = 'AbortError'
        error.code = 'aborted'
        throw error
      }
    }

    const TABS = [
      { id: 'clean', label: 'tabClean' },
      { id: 'trash', label: 'tabTrash' },
      { id: 'history', label: 'tabHistory' },
      { id: 'settings', label: 'tabSettings' },
    ]

    const DEFAULT_SETTINGS = {
      version: 1,
      excludePaths: [],
      ageDays: 7,
      lockRetries: 3,
      trashCaution: true,
      trashRetentionDays: 14,
      historyLimit: 50,
      autoClean: {
        enabled: false,
        thresholdPercent: 85,
        intervalMinutes: 360,
        minCategoryMB: 10,
      },
    }

    const dateTimeFormat =
      typeof Intl.DateTimeFormat === 'function'
        ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
        : null

    function formatDateTime(value) {
      const time = typeof value === 'string' ? Date.parse(value) : NaN
      if (!Number.isFinite(time)) return '—'
      try {
        return dateTimeFormat ? dateTimeFormat.format(new Date(time)) : new Date(time).toLocaleString()
      } catch {
        return new Date(time).toLocaleString()
      }
    }

    function draftFromSettings(settings) {
      const value = settings && typeof settings === 'object' ? settings : DEFAULT_SETTINGS
      const auto = value.autoClean && typeof value.autoClean === 'object' ? value.autoClean : DEFAULT_SETTINGS.autoClean
      return {
        excludePathsText: Array.isArray(value.excludePaths) ? value.excludePaths.join('\n') : '',
        ageDays: String(value.ageDays ?? DEFAULT_SETTINGS.ageDays),
        lockRetries: String(value.lockRetries ?? DEFAULT_SETTINGS.lockRetries),
        trashCaution: value.trashCaution !== false,
        trashRetentionDays: String(value.trashRetentionDays ?? DEFAULT_SETTINGS.trashRetentionDays),
        historyLimit: String(value.historyLimit ?? DEFAULT_SETTINGS.historyLimit),
        autoCleanEnabled: auto.enabled === true,
        autoThresholdPercent: String(auto.thresholdPercent ?? DEFAULT_SETTINGS.autoClean.thresholdPercent),
        autoIntervalMinutes: String(auto.intervalMinutes ?? DEFAULT_SETTINGS.autoClean.intervalMinutes),
        autoMinCategoryMB: String(auto.minCategoryMB ?? DEFAULT_SETTINGS.autoClean.minCategoryMB),
      }
    }

    function parseSettingsDraft(draft, t) {
      function numberField(value, labelKey, min, max, integer) {
        const raw = typeof value === 'string' ? value.trim() : String(value ?? '')
        const number = raw === '' ? NaN : Number(raw)
        const valid =
          Number.isFinite(number) &&
          (!integer || Number.isInteger(number)) &&
          number >= min &&
          number <= max
        if (!valid) {
          return { error: t('settingsInvalidRange', { field: t(labelKey), min, max }) }
        }
        return { value: number }
      }

      const ageDays = numberField(draft.ageDays, 'settingsAge', 1, 3650, true)
      if (ageDays.error) return { ok: false, error: ageDays.error }
      const lockRetries = numberField(draft.lockRetries, 'settingsLockRetries', 0, 10, true)
      if (lockRetries.error) return { ok: false, error: lockRetries.error }
      const trashRetentionDays = numberField(draft.trashRetentionDays, 'settingsTrashRetention', 1, 365, true)
      if (trashRetentionDays.error) return { ok: false, error: trashRetentionDays.error }
      const historyLimit = numberField(draft.historyLimit, 'settingsHistoryLimit', 5, 500, true)
      if (historyLimit.error) return { ok: false, error: historyLimit.error }
      const thresholdPercent = numberField(draft.autoThresholdPercent, 'settingsThreshold', 0, 100, false)
      if (thresholdPercent.error) return { ok: false, error: thresholdPercent.error }
      const intervalMinutes = numberField(draft.autoIntervalMinutes, 'settingsInterval', 5, 10080, true)
      if (intervalMinutes.error) return { ok: false, error: intervalMinutes.error }
      const minCategoryMB = numberField(draft.autoMinCategoryMB, 'settingsMinMB', 0, 1048576, false)
      if (minCategoryMB.error) return { ok: false, error: minCategoryMB.error }

      const excludePaths = String(draft.excludePathsText ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)

      return {
        ok: true,
        settings: {
          version: 1,
          excludePaths,
          ageDays: ageDays.value,
          lockRetries: lockRetries.value,
          trashCaution: draft.trashCaution !== false,
          trashRetentionDays: trashRetentionDays.value,
          historyLimit: historyLimit.value,
          autoClean: {
            enabled: draft.autoCleanEnabled === true,
            thresholdPercent: thresholdPercent.value,
            intervalMinutes: intervalMinutes.value,
            minCategoryMB: minCategoryMB.value,
          },
        },
      }
    }

    function StorageCleanerSection(props) {
      const { t } = props
      const [tab, setTab] = useState('clean')
      const [scanStatus, setScanStatus] = useState('loading')
      const [scanError, setScanError] = useState(null)
      const [scanning, setScanning] = useState(false)
      const [categories, setCategories] = useState([])
      const [disk, setDisk] = useState(null)
      const [selected, setSelected] = useState(null)
      const selectedSet = useMemo(() => selected ?? new Set(), [selected])
      const [query, setQuery] = useState('')
      const [sortBy, setSortBy] = useState('size')
      const [dryRun, setDryRun] = useState(false)
      const [clearing, setClearing] = useState(false)
      const [clearProgress, setClearProgress] = useState(null)
      const [confirmOpen, setConfirmOpen] = useState(false)
      const [notice, setNotice] = useState(null)

      const [trash, setTrash] = useState({ status: 'idle', entries: [], error: null })
      const [trashBusyId, setTrashBusyId] = useState(null)
      const [trashBusyAction, setTrashBusyAction] = useState(null)
      const [confirmTrashEmpty, setConfirmTrashEmpty] = useState(false)

      const [history, setHistory] = useState({ status: 'idle', entries: [], stats: null, error: null })
      const [historyBusy, setHistoryBusy] = useState(false)
      const [confirmHistoryClear, setConfirmHistoryClear] = useState(false)

      const [settings, setSettings] = useState(null)
      const [settingsStatus, setSettingsStatus] = useState('idle')
      const [settingsError, setSettingsError] = useState(null)
      const [settingsDraft, setSettingsDraft] = useState(null)
      const [settingsSaving, setSettingsSaving] = useState(false)
      const [settingsMessage, setSettingsMessage] = useState(null)

      const scanAbortRef = useRef(null)
      const clearAbortRef = useRef(null)
      const scanSeqRef = useRef(0)
      const confirmDialogRef = useRef(null)
      const tabRefs = useRef({})

      useEffect(() => {
        runScan()
        loadSettings()
        return () => {
          if (scanAbortRef.current) scanAbortRef.current.abort()
          if (clearAbortRef.current) clearAbortRef.current.abort()
        }
      }, [])

      useEffect(() => {
        if (tab === 'trash') loadTrash()
        else if (tab === 'history') loadHistory()
      }, [tab])

      useEffect(() => {
        if (!confirmOpen) return undefined
        const previous = document.activeElement
        const dialog = confirmDialogRef.current
        if (dialog) dialog.focus()
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            setConfirmOpen(false)
            return
          }
          if (event.key !== 'Tab' || !dialog) return
          const focusable = dialog.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          )
          if (focusable.length === 0) {
            event.preventDefault()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown)
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          document.body.style.overflow = previousOverflow
          if (previous && typeof previous.focus === 'function') {
            try {
              previous.focus()
            } catch {
              // Ignore focus restoration failures.
            }
          }
        }
      }, [confirmOpen])

      async function runScan(options = {}) {
        const controller = new AbortController()
        const seq = ++scanSeqRef.current
        if (scanAbortRef.current) scanAbortRef.current.abort()
        scanAbortRef.current = controller
        setScanning(true)
        setScanError(null)
        if (!options.quiet) setScanStatus('loading')
        try {
          const value = await postJson('scan', {}, controller.signal)
          if (seq !== scanSeqRef.current) return
          const nextCategories = value && Array.isArray(value.categories) ? value.categories : []
          setCategories(nextCategories)
          setDisk(value && value.disk ? value.disk : null)
          setSelected((previous) => {
            const next = new Set()
            for (const category of nextCategories) {
              if (!isSelectable(category)) continue
              const choose = previous === null ? category.defaultSelected === true : previous.has(category.id)
              if (choose) next.add(category.id)
            }
            return next
          })
          setScanStatus('ready')
          setScanning(false)
        } catch (error) {
          if (seq !== scanSeqRef.current) return
          setScanning(false)
          if (isAbortError(error)) {
            if (!options.quiet) setScanStatus((previous) => (previous === 'loading' ? 'cancelled' : previous))
            return
          }
          if (options.quiet) {
            setNotice({
              tone: 'error',
              text: t('noticeScanFailed'),
              details: [describeError(error, t)],
            })
          } else {
            setScanError(describeError(error, t))
            setScanStatus('error')
          }
        }
      }

      function cancelScan() {
        if (scanAbortRef.current) scanAbortRef.current.abort()
        setNotice({ tone: 'neutral', text: t('noticeCancelled') })
      }

      async function loadSettings() {
        setSettingsStatus('loading')
        setSettingsError(null)
        try {
          const value = await postJson('settings', {})
          const next = value && value.settings ? value.settings : DEFAULT_SETTINGS
          setSettings(next)
          setSettingsDraft(draftFromSettings(next))
          setSettingsStatus('ready')
        } catch (error) {
          setSettingsStatus('error')
          setSettingsError(describeError(error, t))
        }
      }

      async function loadTrash() {
        setTrash((previous) => ({ ...previous, status: 'loading', error: null }))
        try {
          const value = await postJson('trash', { action: 'list' })
          setTrash({
            status: 'ready',
            entries: value && Array.isArray(value.entries) ? value.entries : [],
            error: null,
          })
        } catch (error) {
          setTrash((previous) => ({
            ...previous,
            status: 'error',
            error: describeError(error, t),
          }))
        }
      }

      async function loadHistory() {
        setHistory((previous) => ({ ...previous, status: 'loading', error: null }))
        try {
          const value = await postJson('history', { action: 'list' })
          setHistory({
            status: 'ready',
            entries: value && Array.isArray(value.entries) ? value.entries : [],
            stats: value && value.stats ? value.stats : null,
            error: null,
          })
        } catch (error) {
          setHistory((previous) => ({
            ...previous,
            status: 'error',
            error: describeError(error, t),
          }))
        }
      }

      async function restoreTrashEntry(entryId) {
        if (trashBusyId !== null || trashBusyAction !== null) return
        setTrashBusyId(entryId)
        try {
          const value = await postJson('trash', { action: 'restore', entryId })
          const restored = value && Array.isArray(value.restored) ? value.restored : []
          const failed = value && Array.isArray(value.failed) ? value.failed : []
          setTrash({
            status: 'ready',
            entries: value && Array.isArray(value.entries) ? value.entries : [],
            error: null,
          })
          setNotice({
            tone: failed.length > 0 ? 'warning' : 'success',
            text:
              failed.length > 0
                ? t('trashRestorePartial', { count: failed.length })
                : t('trashRestored', { count: restored.length }),
            details: failed.slice(0, 6).map((item) => `${item.path}: ${item.message}`),
          })
          runScan({ quiet: true })
        } catch (error) {
          setNotice({
            tone: 'error',
            text: t('trashFailed'),
            details: [describeError(error, t)],
          })
        } finally {
          setTrashBusyId(null)
        }
      }

      async function emptyTrash() {
        if (trashBusyAction !== null) return
        setTrashBusyAction('empty')
        setConfirmTrashEmpty(false)
        try {
          const value = await postJson('trash', { action: 'empty' })
          setTrash({
            status: 'ready',
            entries: value && Array.isArray(value.entries) ? value.entries : [],
            error: null,
          })
          setNotice({
            tone: 'success',
            text: t('trashEmptyDone', { count: value && Number.isFinite(value.removed) ? value.removed : 0 }),
          })
          runScan({ quiet: true })
        } catch (error) {
          setNotice({
            tone: 'error',
            text: t('trashFailed'),
            details: [describeError(error, t)],
          })
        } finally {
          setTrashBusyAction(null)
        }
      }

      async function clearHistory() {
        if (historyBusy) return
        setHistoryBusy(true)
        setConfirmHistoryClear(false)
        try {
          const value = await postJson('history', { action: 'clear' })
          setHistory((previous) => ({
            status: 'ready',
            entries: value && Array.isArray(value.entries) ? value.entries : [],
            stats: value && value.stats ? value.stats : previous.stats,
            error: null,
          }))
          setNotice({ tone: 'success', text: t('historyCleared') })
        } catch (error) {
          setNotice({
            tone: 'error',
            text: t('historyLoadFailed'),
            details: [describeError(error, t)],
          })
        } finally {
          setHistoryBusy(false)
        }
      }

      function updateDraft(patch) {
        setSettingsDraft((previous) => (previous ? { ...previous, ...patch } : previous))
      }

      async function saveSettings() {
        if (!settingsDraft || settingsSaving) return
        const parsed = parseSettingsDraft(settingsDraft, t)
        if (!parsed.ok) {
          setSettingsMessage({ tone: 'error', text: parsed.error })
          return
        }
        setSettingsSaving(true)
        setSettingsMessage(null)
        try {
          const value = await postJson('settings', { settings: parsed.settings })
          const next = value && value.settings ? value.settings : parsed.settings
          setSettings(next)
          setSettingsDraft(draftFromSettings(next))
          setSettingsStatus('ready')
          setSettingsMessage({ tone: 'success', text: t('settingsSaved') })
          if (!clearing) runScan({ quiet: true })
        } catch (error) {
          setSettingsMessage({
            tone: 'error',
            text: t('settingsErrorSave'),
            details: [describeError(error, t)],
          })
        } finally {
          setSettingsSaving(false)
        }
      }

      function selectTab(nextTab) {
        if (nextTab === tab) return
        setTab(nextTab)
        setNotice(null)
        setConfirmTrashEmpty(false)
        setConfirmHistoryClear(false)
      }

      function handleTabKeyDown(event) {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const currentIndex = TABS.findIndex((item) => item.id === tab)
        let nextIndex = currentIndex
        if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length
        else if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length
        else if (event.key === 'Home') nextIndex = 0
        else nextIndex = TABS.length - 1
        event.preventDefault()
        const nextTab = TABS[nextIndex].id
        selectTab(nextTab)
        const node = tabRefs.current[nextTab]
        if (node) node.focus()
      }

      function toggleSelected(id) {
        setSelected((previous) => {
          const next = new Set(previous ?? [])
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      function selectSafe() {
        setSelected((previous) => {
          const next = new Set(previous ?? [])
          for (const category of categories) {
            if (category && category.risk === 'safe' && isSelectable(category)) next.add(category.id)
          }
          return next
        })
      }

      function selectNone() {
        setSelected(new Set())
      }

      function openConfirm() {
        if (clearing || scanning) return
        const chosen = categories.filter((category) => selectedSet.has(category.id) && isSelectable(category))
        if (chosen.length === 0) return
        setConfirmOpen(true)
      }

      function cancelClear() {
        if (clearAbortRef.current) clearAbortRef.current.abort()
      }

      async function performClear(ids, preview) {
        if (ids.length === 0) return
        setConfirmOpen(false)
        const controller = new AbortController()
        clearAbortRef.current = controller
        setClearing(true)
        setNotice(null)
        setClearProgress({ done: 0, total: ids.length, currentId: ids[0] })
        const results = []
        try {
          for (let index = 0; index < ids.length; index += 1) {
            throwIfAborted(controller.signal)
            const id = ids[index]
            setClearProgress({
              done: index,
              total: ids.length,
              currentId: id,
            })
            const value = await postJson('clear', { ids: [id], dryRun: preview }, controller.signal)
            if (value && Array.isArray(value.results)) results.push(...value.results)
            setClearProgress({
              done: index + 1,
              total: ids.length,
              currentId: index + 1 < ids.length ? ids[index + 1] : null,
            })
          }
          const reclaimed = results.reduce((sum, result) => sum + (Number(result.reclaimed) || 0), 0)
          const moved = results.reduce((sum, result) => sum + (Number(result.moved) || 0), 0)
          const skipped = results.reduce((sum, result) => sum + (Number(result.skippedCount) || 0), 0)
          const failures = results.filter((result) => result && result.error)
          const failureDetails = failures
            .slice(0, 6)
            .map((result) => `${t(`cat.${result.id}.name`)}: ${result.error}`)
          if (preview) {
            const text =
              moved > 0
                ? t('noticePreviewMoved', { size: formatBytes(reclaimed), moved: formatBytes(moved) })
                : t('noticePreview', { size: formatBytes(reclaimed) })
            setNotice({
              tone: failures.length > 0 ? 'warning' : 'success',
              text,
              details: failureDetails,
            })
          } else {
            if (results.length > 0 && failures.length === results.length) {
              setNotice({
                tone: 'error',
                text: t('noticeClearAllFailed', { count: results.length }),
                details: failureDetails,
              })
            } else if (skipped > 0) {
              const details = []
              if (moved > 0) details.push(t('movedSummary', { size: formatBytes(moved) }))
              for (const result of results) {
                for (const item of Array.isArray(result.skipped) ? result.skipped : []) {
                  details.push(`${item.path}: ${item.message || item.code || ''}`)
                }
              }
              if (failureDetails.length > 0) details.push(...failureDetails)
              setNotice({
                tone: 'warning',
                text: t('noticeSkipped', { size: formatBytes(reclaimed), count: skipped }),
                details: details.slice(0, 8),
              })
            } else if (moved > 0 && failures.length === 0) {
              setNotice({
                tone: 'success',
                text: t('noticeClearedMoved', { size: formatBytes(reclaimed), moved: formatBytes(moved) }),
              })
            } else if (failures.length > 0) {
              setNotice({
                tone: 'warning',
                text: t('noticeClearPartial', { size: formatBytes(reclaimed), count: failures.length }),
                details: failureDetails,
              })
            } else {
              setNotice({
                tone: 'success',
                text: t('noticeCleared', { size: formatBytes(reclaimed) }),
              })
            }
            await runScan({ quiet: true })
          }
        } catch (error) {
          if (isAbortError(error)) {
            setNotice({
              tone: 'neutral',
              text: t('noticeCancelledProgress', { done: results.length, total: ids.length }),
            })
          } else {
            setNotice({
              tone: 'error',
              text: t('noticeClearAllFailed', { count: ids.length }),
              details: [describeError(error, t)],
            })
          }
          if (!preview) await runScan({ quiet: true })
        } finally {
          if (clearAbortRef.current === controller) clearAbortRef.current = null
          setClearing(false)
          setClearProgress(null)
        }
      }

      function renderNoticeBox(value) {
        if (!value) return null
        const details = Array.isArray(value.details) ? value.details.filter(Boolean) : []
        return h(
          'div',
          {
            className: 'dsc-notice',
            'data-tone': value.tone,
            role: value.tone === 'error' ? 'alert' : 'status',
          },
          h(
            'div',
            { className: 'dsc-notice-head' },
            h('span', { className: 'dsc-notice-dot', 'aria-hidden': 'true' }),
            h('p', { className: 'dsc-notice-title' }, value.text),
          ),
          details.length > 0
            ? h(
                'details',
                { className: 'dsc-details' },
                h('summary', null, t('noticeDetails')),
                h(
                  'ul',
                  null,
                  details.map((line, index) => h('li', { key: index }, String(line))),
                ),
              )
            : null,
        )
      }

      function renderState(options) {
        return h(
          'div',
          {
            className: `dsc-state${options.error ? ' dsc-state-error' : ''}`,
            role: options.error ? 'alert' : 'status',
          },
          h('h4', { className: 'dsc-state-title' }, options.title),
          options.body ? h('p', { className: 'dsc-state-body' }, options.body) : null,
          options.action
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dsc-btn',
                  onClick: options.action.onClick,
                  disabled: options.action.disabled === true,
                },
                options.action.label,
              )
            : null,
        )
      }

      function renderLoading(label) {
        return h(
          'div',
          { className: 'dsc-loading', role: 'status' },
          h('p', { className: 'dsc-loading-text' }, label),
          h('div', { className: 'dsc-skeleton dsc-skeleton-hero' }),
          h('div', { className: 'dsc-skeleton dsc-skeleton-row' }),
          h('div', { className: 'dsc-skeleton dsc-skeleton-row' }),
        )
      }

      function refreshGlyph() {
        return h(
          'svg',
          {
            className: 'dsc-refresh-icon',
            viewBox: '0 0 16 16',
            fill: 'none',
            'aria-hidden': 'true',
          },
          h('path', {
            d: 'M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3',
            stroke: 'currentColor',
            strokeWidth: '1.5',
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
        )
      }

      function renderTabs() {
        return h(
          'div',
          {
            className: 'dsc-tabs',
            role: 'tablist',
            'aria-label': t('tabsLabel'),
            onKeyDown: handleTabKeyDown,
          },
          TABS.map((item) =>
            h(
              'button',
              {
                key: item.id,
                type: 'button',
                role: 'tab',
                id: `dsc-tab-${item.id}`,
                'aria-selected': tab === item.id ? 'true' : 'false',
                'aria-controls': `dsc-panel-${item.id}`,
                tabIndex: tab === item.id ? 0 : -1,
                className: 'dsc-tab',
                ref: (node) => {
                  tabRefs.current[item.id] = node
                },
                onClick: () => selectTab(item.id),
              },
              t(item.label),
            ),
          ),
        )
      }

      function renderDiskHero() {
        if (!disk) {
          return h(
            'div',
            { className: 'dsc-hero' },
            h(
              'div',
              { className: 'dsc-hero-head' },
              h(
                'div',
                { className: 'dsc-hero-copy' },
                h('p', { className: 'dsc-hero-title' }, t('diskTitle')),
                h('p', { className: 'dsc-hero-sub' }, t('diskUnknown')),
              ),
            ),
          )
        }
        const percent = percentOf(disk)
        const high = percent !== null && percent >= 90
        return h(
          'div',
          { className: 'dsc-hero' },
          h(
            'div',
            { className: 'dsc-hero-head' },
            h(
              'div',
              { className: 'dsc-hero-copy' },
              h('p', { className: 'dsc-hero-title' }, t('diskTitle')),
              h(
                'p',
                { className: 'dsc-hero-sub' },
                t('diskUsed', {
                  used: formatBytes(disk.used),
                  total: formatBytes(disk.total),
                  free: formatBytes(disk.free),
                }),
              ),
            ),
            h(
              'span',
              { className: 'dsc-hero-badge', 'data-high': high ? 'true' : 'false' },
              t('diskPercent', { percent: percent ?? 0 }),
            ),
          ),
          h(
            'div',
            {
              className: 'dsc-disk-track',
              role: 'progressbar',
              'aria-label': t('diskAria'),
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': percent ?? 0,
            },
            h('div', {
              className: 'dsc-disk-fill',
              'data-high': high ? 'true' : 'false',
              style: { width: `${percent ?? 0}%` },
            }),
          ),
        )
      }

      function renderRow(category) {
        const selectable = isSelectable(category)
        const checked = selectedSet.has(category.id)
        const name = t(`cat.${category.id}.name`)
        const description = t(`cat.${category.id}.desc`)
        const paths = pathSummary(category.displayPaths)
        const disabled = !selectable || clearing
        return h(
          'li',
          { key: category.id },
          h(
            'label',
            {
              className: 'dsc-row',
              'data-disabled': selectable ? 'false' : 'true',
            },
            h('input', {
              type: 'checkbox',
              className: 'dsc-check',
              checked,
              disabled,
              onChange: () => toggleSelected(category.id),
              'aria-label': name,
            }),
            h(
              'div',
              { className: 'dsc-row-main' },
              h(
                'div',
                { className: 'dsc-row-top' },
                h('span', { className: 'dsc-name' }, name),
                category.risk && category.risk !== 'safe'
                  ? h(
                      'span',
                      { className: 'dsc-tag', 'data-risk': category.risk },
                      t(`risk.${category.risk}`),
                    )
                  : null,
                category.ageDays
                  ? h(
                      'span',
                      { className: 'dsc-tag dsc-tag-age' },
                      t('ageTag', { days: category.ageDays }),
                    )
                  : null,
              ),
              h('span', { className: 'dsc-desc' }, description),
              paths
                ? h(
                    'span',
                    {
                      className: 'dsc-path',
                      title: Array.isArray(category.displayPaths)
                        ? category.displayPaths.join('\n')
                        : undefined,
                    },
                    paths,
                  )
                : null,
            ),
            h(
              'div',
              { className: 'dsc-row-size' },
              category.error
                ? h(
                    'span',
                    { className: 'dsc-size-error', title: category.error },
                    t('unreadable'),
                  )
                : selectable
                  ? [
                      h(
                        'span',
                        { key: 'bytes', className: 'dsc-size-value' },
                        formatBytes(category.bytes),
                      ),
                      h(
                        'span',
                        { key: 'files', className: 'dsc-size-files' },
                        t('files', { count: formatCount(category.files) }),
                      ),
                    ]
                  : h(
                      'span',
                      { className: 'dsc-size-files' },
                      t('files', { count: formatCount(category.files || 0) }),
                    ),
            ),
          ),
        )
      }

      function renderCleanPanel() {
        const available = categories.filter(
          (category) => category && (category.exists === true || category.error),
        )
        const normalizedQuery = query.trim().toLowerCase()
        const visible = available
          .filter((category) => {
            if (!normalizedQuery) return true
            const name = String(t(`cat.${category.id}.name`)).toLowerCase()
            const description = String(t(`cat.${category.id}.desc`)).toLowerCase()
            const paths = Array.isArray(category.displayPaths)
              ? category.displayPaths.join(' ').toLowerCase()
              : ''
            return (
              name.includes(normalizedQuery) ||
              description.includes(normalizedQuery) ||
              paths.includes(normalizedQuery) ||
              String(category.id).toLowerCase().includes(normalizedQuery)
            )
          })
          .sort((left, right) => {
            if (sortBy === 'name') {
              return String(t(`cat.${left.id}.name`)).localeCompare(String(t(`cat.${right.id}.name`)))
            }
            return (Number(right.bytes) || 0) - (Number(left.bytes) || 0)
          })
        const selectableCategories = available.filter(isSelectable)
        const safeSelectable = selectableCategories.filter((category) => category.risk === 'safe')
        const selectedCategories = selectableCategories.filter((category) => selectedSet.has(category.id))
        const selectedBytes = selectedCategories.reduce(
          (sum, category) => sum + (Number(category.bytes) || 0),
          0,
        )
        const canClear = selectedCategories.length > 0 && !scanning && !clearing

        let body = null
        if (scanStatus === 'loading') {
          body = renderLoading(t('loading'))
        } else if (scanStatus === 'error') {
          body = renderState({
            error: true,
            title: t('errorTitle'),
            body: scanError || t('errorUnknown'),
            action: { label: t('retry'), onClick: () => runScan() },
          })
        } else if (scanStatus === 'cancelled') {
          body = renderState({
            title: t('noticeCancelled'),
            action: { label: t('retry'), onClick: () => runScan() },
          })
        } else if (available.length === 0) {
          body = renderState({
            title: t('emptyTitle'),
            body: t('emptyBody'),
            action: { label: t('refresh'), onClick: () => runScan(), disabled: scanning },
          })
        } else if (visible.length === 0) {
          body = renderState({
            title: t('noMatchesTitle'),
            body: t('noMatchesBody'),
          })
        } else {
          const grouped = new Map()
          for (const category of visible) {
            const group = category.group || 'dev'
            if (!grouped.has(group)) grouped.set(group, [])
            grouped.get(group).push(category)
          }
          const ordered = [...grouped.entries()].sort(
            (left, right) => (GROUP_ORDER[left[0]] ?? 99) - (GROUP_ORDER[right[0]] ?? 99),
          )
          body = h(
            'div',
            { className: 'dsc-groups' },
            ordered.map(([group, items]) => {
              const totalBytes = items.reduce(
                (sum, category) => sum + (Number(category.bytes) || 0),
                0,
              )
              return h(
                'section',
                { key: group, className: 'dsc-group', 'aria-labelledby': `dsc-group-${group}` },
                h(
                  'div',
                  { className: 'dsc-group-head' },
                  h('h4', { className: 'dsc-group-title', id: `dsc-group-${group}` }, t(`group.${group}`)),
                  h(
                    'span',
                    { className: 'dsc-group-summary' },
                    t('groupSummary', {
                      count: items.length,
                      size: formatBytes(totalBytes),
                    }),
                  ),
                ),
                h('ul', { className: 'dsc-rows' }, items.map(renderRow)),
              )
            }),
          )
        }

        const progress = clearing && clearProgress ? clearProgress : null
        const percent =
          progress && progress.total > 0
            ? Math.min(100, Math.round((progress.done / progress.total) * 100))
            : 0

        return h(
          'div',
          {
            className: 'dsc-panel',
            role: 'tabpanel',
            id: 'dsc-panel-clean',
            'aria-labelledby': 'dsc-tab-clean',
            tabIndex: -1,
          },
          renderDiskHero(),
          renderNoticeBox(notice),
          h(
            'div',
            { className: 'dsc-tools' },
            h(
              'div',
              { className: 'dsc-tools-filter' },
              h('input', {
                type: 'search',
                className: 'dsc-search',
                value: query,
                placeholder: t('searchPlaceholder'),
                'aria-label': t('searchLabel'),
                onChange: (event) => setQuery(event.target.value),
              }),
              h(
                'select',
                {
                  className: 'dsc-select',
                  value: sortBy,
                  'aria-label': t('sortLabel'),
                  onChange: (event) => setSortBy(event.target.value),
                },
                h('option', { value: 'size' }, t('sortSize')),
                h('option', { value: 'name' }, t('sortName')),
              ),
              h(
                'label',
                { className: 'dsc-dryrun' },
                h('input', {
                  type: 'checkbox',
                  className: 'dsc-check',
                  checked: dryRun,
                  disabled: clearing,
                  onChange: (event) => setDryRun(event.target.checked),
                }),
                t('dryRunLabel'),
              ),
            ),
            h(
              'div',
              { className: 'dsc-tools-actions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsc-btn',
                  disabled: clearing || scanning || safeSelectable.length === 0,
                  onClick: selectSafe,
                },
                t('selectSafe'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsc-btn',
                  disabled: clearing || selectedSet.size === 0,
                  onClick: selectNone,
                },
                t('selectNone'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsc-btn dsc-refresh',
                  disabled: clearing || scanning,
                  'data-spinning': scanning ? 'true' : 'false',
                  onClick: () => runScan(),
                },
                refreshGlyph(),
                t(scanning ? 'refreshing' : 'refresh'),
              ),
              scanning
                ? h(
                    'button',
                    { type: 'button', className: 'dsc-btn', onClick: cancelScan },
                    t('cancelScan'),
                  )
                : null,
              clearing
                ? h(
                    'button',
                    { type: 'button', className: 'dsc-btn', onClick: cancelClear },
                    t('cancelClear'),
                  )
                : null,
            ),
          ),
          dryRun ? h('p', { className: 'dsc-hint' }, t('dryRunHint')) : null,
          body,
          progress
            ? h(
                'div',
                {
                  className: 'dsc-progress',
                  role: 'progressbar',
                  'aria-label': t('dialogClearingLabel'),
                  'aria-valuemin': 0,
                  'aria-valuemax': progress.total,
                  'aria-valuenow': progress.done,
                },
                h(
                  'div',
                  { className: 'dsc-progress-label' },
                  h(
                    'span',
                    null,
                    t('dialogClearing', { done: progress.done, total: progress.total }),
                  ),
                  h('span', null, `${percent}%`),
                ),
                h(
                  'div',
                  { className: 'dsc-progress-track' },
                  h('div', { className: 'dsc-progress-fill', style: { width: `${percent}%` } }),
                ),
              )
            : null,
          available.length > 0
            ? h(
                'div',
                { className: 'dsc-actionbar' },
                h(
                  'div',
                  { className: 'dsc-action-summary' },
                  h(
                    'span',
                    { className: 'dsc-action-count' },
                    t('selectedCount', { count: selectedCategories.length }),
                  ),
                  h(
                    'span',
                    { className: 'dsc-action-bytes' },
                    t('approxFree', { size: formatBytes(selectedBytes) }),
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
            : null,
          h(
            'div',
            { className: 'dsc-footnotes' },
            h('p', { className: 'dsc-footnote' }, t('footnoteOne')),
            h('p', { className: 'dsc-footnote' }, t('footnoteTwo')),
          ),
        )
      }

      function renderTrashPanel() {
        const entries = trash.entries || []
        const loading = trash.status === 'loading' || trash.status === 'idle'
        const busy = trashBusyId !== null || trashBusyAction !== null
        const retentionDays = settings?.trashRetentionDays ?? DEFAULT_SETTINGS.trashRetentionDays

        let body = null
        if (loading) {
          body = renderLoading(t('trashLoading'))
        } else if (trash.status === 'error') {
          body = renderState({
            error: true,
            title: t('trashFailed'),
            body: trash.error || t('errorUnknown'),
            action: { label: t('retry'), onClick: loadTrash },
          })
        } else if (entries.length === 0) {
          body = renderState({
            title: t('trashEmptyTitle'),
            body: t('trashEmptyBody'),
            action: { label: t('trashRefresh'), onClick: loadTrash },
          })
        } else {
          body = h(
            'ul',
            { className: 'dsc-list' },
            entries.map((entry) =>
              h(
                'li',
                { key: entry.id },
                h(
                  'div',
                  { className: 'dsc-card' },
                  h(
                    'div',
                    { className: 'dsc-item-head' },
                    h(
                      'div',
                      { className: 'dsc-item-copy' },
                      h('span', { className: 'dsc-item-title' }, t(`cat.${entry.categoryId}.name`)),
                      h(
                        'span',
                        { className: 'dsc-item-meta' },
                        `${formatBytes(entry.bytes)} · ${t('files', { count: formatCount(entry.files) })}`,
                      ),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsc-btn',
                        disabled: busy,
                        onClick: () => restoreTrashEntry(entry.id),
                      },
                      trashBusyId === entry.id ? t('trashRestoring') : t('trashRestore'),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'dsc-item-dates' },
                    `${t('trashCreatedAt', { date: formatDateTime(entry.createdAt) })} · ${t('trashExpires', {
                      date: formatDateTime(entry.expiresAt),
                    })}`,
                  ),
                  pathSummary(entry.paths)
                    ? h('div', { className: 'dsc-path' }, pathSummary(entry.paths))
                    : null,
                ),
              ),
            ),
          )
        }

        return h(
          'div',
          {
            className: 'dsc-panel',
            role: 'tabpanel',
            id: 'dsc-panel-trash',
            'aria-labelledby': 'dsc-tab-trash',
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'dsc-panel-head' },
            h('h3', { className: 'dsc-panel-title' }, t('trashTitle')),
            h('p', { className: 'dsc-panel-desc' }, t('trashDesc', { days: retentionDays })),
          ),
          renderNoticeBox(notice),
          h(
            'div',
            { className: 'dsc-panel-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsc-btn dsc-refresh',
                disabled: loading || busy,
                'data-spinning': loading ? 'true' : 'false',
                onClick: loadTrash,
              },
              refreshGlyph(),
              t('trashRefresh'),
            ),
            entries.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsc-btn dsc-btn-danger',
                    disabled: loading || busy || confirmTrashEmpty,
                    onClick: () => setConfirmTrashEmpty(true),
                  },
                  t('trashEmptyAll'),
                )
              : null,
          ),
          confirmTrashEmpty
            ? h(
                'div',
                { className: 'dsc-inline-confirm', role: 'group', 'aria-label': t('trashEmptyAll') },
                h('span', null, t('trashEmptyConfirm')),
                h(
                  'div',
                  { className: 'dsc-inline-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsc-btn',
                      disabled: trashBusyAction !== null,
                      onClick: () => setConfirmTrashEmpty(false),
                    },
                    t('dialogCancel'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsc-btn dsc-btn-primary',
                      disabled: trashBusyAction !== null,
                      onClick: emptyTrash,
                    },
                    trashBusyAction === 'empty' ? t('trashLoading') : t('trashEmptyAll'),
                  ),
                ),
              )
            : null,
          body,
        )
      }

      function historyResultLine(result) {
        const parts = [String(t(`cat.${result.id}.name`))]
        if (result.error) parts.push(String(result.error).split('\n')[0])
        if (Number(result.reclaimed) > 0) parts.push(formatBytes(result.reclaimed))
        if (Number(result.moved) > 0) {
          parts.push(t('movedSummary', { size: formatBytes(result.moved) }))
        }
        if (Number(result.skippedCount) > 0) {
          parts.push(t('historySkipped', { count: formatCount(result.skippedCount) }))
        }
        return parts.join(' · ')
      }

      function renderHistoryPanel() {
        const entries = history.entries || []
        const loading = history.status === 'loading' || history.status === 'idle'
        const stats = history.stats || {
          runs: 0,
          totalReclaimed: 0,
          totalMoved: 0,
          lastRunAt: null,
        }

        let body = null
        if (loading) {
          body = renderLoading(t('historyLoading'))
        } else if (history.status === 'error') {
          body = renderState({
            error: true,
            title: t('historyLoadFailed'),
            body: history.error || t('errorUnknown'),
            action: { label: t('retry'), onClick: loadHistory },
          })
        } else if (entries.length === 0) {
          body = renderState({
            title: t('historyEmptyTitle'),
            body: t('historyEmptyBody'),
          })
        } else {
          body = h(
            'ul',
            { className: 'dsc-list' },
            entries.map((entry) =>
              h(
                'li',
                { key: entry.id },
                h(
                  'div',
                  { className: 'dsc-card' },
                  h(
                    'div',
                    { className: 'dsc-item-head' },
                    h(
                      'div',
                      { className: 'dsc-item-copy' },
                      h('span', { className: 'dsc-item-title' }, formatDateTime(entry.at)),
                      h(
                        'span',
                        { className: 'dsc-item-meta' },
                        `${entry.trigger === 'auto' ? t('historyAuto') : t('historyManual')} · ${t(
                          'historyReclaimed',
                        )}: ${formatBytes(entry.reclaimed)} · ${t('historyMoved')}: ${formatBytes(
                          entry.moved,
                        )}${
                          Number(entry.skipped) > 0
                            ? ` · ${t('historySkipped', { count: formatCount(entry.skipped) })}`
                            : ''
                        }`,
                      ),
                    ),
                  ),
                  Array.isArray(entry.results) && entry.results.length > 0
                    ? h(
                        'details',
                        { className: 'dsc-details' },
                        h('summary', null, t('noticeDetails')),
                        h(
                          'ul',
                          null,
                          entry.results.map((result, index) =>
                            h('li', { key: index }, historyResultLine(result)),
                          ),
                        ),
                      )
                    : null,
                ),
              ),
            ),
          )
        }

        return h(
          'div',
          {
            className: 'dsc-panel',
            role: 'tabpanel',
            id: 'dsc-panel-history',
            'aria-labelledby': 'dsc-tab-history',
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'dsc-panel-head' },
            h('h3', { className: 'dsc-panel-title' }, t('historyTitle')),
            h('p', { className: 'dsc-panel-desc' }, t('historyDesc')),
          ),
          renderNoticeBox(notice),
          h(
            'div',
            { className: 'dsc-panel-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsc-btn dsc-refresh',
                disabled: loading || historyBusy,
                'data-spinning': loading ? 'true' : 'false',
                onClick: loadHistory,
              },
              refreshGlyph(),
              t('trashRefresh'),
            ),
            entries.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsc-btn dsc-btn-danger',
                    disabled: loading || historyBusy || confirmHistoryClear,
                    onClick: () => setConfirmHistoryClear(true),
                  },
                  t('historyClear'),
                )
              : null,
          ),
          confirmHistoryClear
            ? h(
                'div',
                { className: 'dsc-inline-confirm', role: 'group', 'aria-label': t('historyClear') },
                h('span', null, t('historyClearConfirm')),
                h(
                  'div',
                  { className: 'dsc-inline-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsc-btn',
                      disabled: historyBusy,
                      onClick: () => setConfirmHistoryClear(false),
                    },
                    t('dialogCancel'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsc-btn dsc-btn-primary',
                      disabled: historyBusy,
                      onClick: clearHistory,
                    },
                    historyBusy ? t('historyClearing') : t('dialogConfirm'),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'dsc-stat-grid' },
            h(
              'div',
              { className: 'dsc-stat-card' },
              h('span', { className: 'dsc-stat-label' }, t('historyRuns')),
              h('span', { className: 'dsc-stat-value' }, formatCount(stats.runs)),
            ),
            h(
              'div',
              { className: 'dsc-stat-card' },
              h('span', { className: 'dsc-stat-label' }, t('historyReclaimed')),
              h('span', { className: 'dsc-stat-value' }, formatBytes(stats.totalReclaimed)),
            ),
            h(
              'div',
              { className: 'dsc-stat-card' },
              h('span', { className: 'dsc-stat-label' }, t('historyMoved')),
              h('span', { className: 'dsc-stat-value' }, formatBytes(stats.totalMoved)),
            ),
          ),
          stats.lastRunAt
            ? h(
                'p',
                { className: 'dsc-hint' },
                t('historyLastRun', { date: formatDateTime(stats.lastRunAt) }),
              )
            : null,
          body,
        )
      }

      function renderSettingsPanel() {
        const loading = settingsStatus === 'loading' || settingsStatus === 'idle'
        const busy = settingsSaving
        const saveDisabled = settingsSaving || clearing

        function numberField(key, labelKey, hintKey, min, max, integer) {
          return h(
            'label',
            { className: 'dsc-field', key },
            h('span', { className: 'dsc-field-label' }, t(labelKey)),
            h('input', {
              className: 'dsc-input',
              type: 'number',
              min,
              max,
              step: integer ? 1 : 'any',
              inputMode: integer ? 'numeric' : 'decimal',
              value: settingsDraft[key],
              disabled: busy,
              onChange: (event) => updateDraft({ [key]: event.target.value }),
            }),
            h('p', { className: 'dsc-hint' }, t(hintKey)),
          )
        }

        function toggleField(key, labelKey, hintKey) {
          return h(
            'label',
            { className: 'dsc-toggle', key },
            h('input', {
              type: 'checkbox',
              className: 'dsc-check',
              checked: Boolean(settingsDraft[key]),
              disabled: busy,
              onChange: (event) => updateDraft({ [key]: event.target.checked }),
            }),
            h(
              'span',
              { className: 'dsc-toggle-copy' },
              h('span', { className: 'dsc-field-label' }, t(labelKey)),
              h('span', { className: 'dsc-hint' }, t(hintKey)),
            ),
          )
        }

        let body = null
        if (loading) {
          body = renderLoading(t('settingsLoading'))
        } else if (settingsStatus === 'error') {
          body = renderState({
            error: true,
            title: t('settingsLoadFailed'),
            body: settingsError || t('errorUnknown'),
            action: { label: t('settingsRetry'), onClick: loadSettings },
          })
        } else if (!settingsDraft) {
          body = renderState({
            title: t('settingsLoadFailed'),
            action: { label: t('settingsRetry'), onClick: loadSettings },
          })
        } else {
          body = h(
            'div',
            { className: 'dsc-settings-form' },
            renderNoticeBox(settingsMessage),
            h(
              'label',
              { className: 'dsc-field' },
              h('span', { className: 'dsc-field-label' }, t('settingsExclude')),
              h('textarea', {
                className: 'dsc-textarea',
                rows: 4,
                spellCheck: false,
                value: settingsDraft.excludePathsText,
                disabled: busy,
                placeholder: '~/projects\n/tmp/my-cache',
                onChange: (event) => updateDraft({ excludePathsText: event.target.value }),
              }),
              h('p', { className: 'dsc-hint' }, t('settingsExcludeHint')),
            ),
            h(
              'div',
              { className: 'dsc-form-grid' },
              numberField('ageDays', 'settingsAge', 'settingsAgeHint', 1, 3650, true),
              numberField('lockRetries', 'settingsLockRetries', 'settingsLockRetriesHint', 0, 10, true),
              numberField(
                'trashRetentionDays',
                'settingsTrashRetention',
                'settingsTrashRetentionHint',
                1,
                365,
                true,
              ),
              numberField(
                'historyLimit',
                'settingsHistoryLimit',
                'settingsHistoryLimitHint',
                5,
                500,
                true,
              ),
            ),
            toggleField('trashCaution', 'settingsTrashCaution', 'settingsTrashCautionHint'),
            h(
              'fieldset',
              { className: 'dsc-fieldset' },
              h('legend', { className: 'dsc-fieldset-legend' }, t('settingsAuto')),
              toggleField('autoCleanEnabled', 'settingsAutoToggle', 'settingsAutoToggleHint'),
              h(
                'div',
                { className: 'dsc-form-grid' },
                numberField(
                  'autoThresholdPercent',
                  'settingsThreshold',
                  'settingsThresholdHint',
                  0,
                  100,
                  false,
                ),
                numberField(
                  'autoIntervalMinutes',
                  'settingsInterval',
                  'settingsIntervalHint',
                  5,
                  10080,
                  true,
                ),
                numberField(
                  'autoMinCategoryMB',
                  'settingsMinMB',
                  'settingsMinMBHint',
                  0,
                  1048576,
                  false,
                ),
              ),
            ),
            h(
              'div',
              { className: 'dsc-form-actions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsc-btn dsc-btn-primary',
                  disabled: saveDisabled,
                  onClick: saveSettings,
                },
                settingsSaving ? t('settingsSaving') : t('settingsSave'),
              ),
            ),
          )
        }

        return h(
          'div',
          {
            className: 'dsc-panel',
            role: 'tabpanel',
            id: 'dsc-panel-settings',
            'aria-labelledby': 'dsc-tab-settings',
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'dsc-panel-head' },
            h('h3', { className: 'dsc-panel-title' }, t('settingsTitle')),
            h('p', { className: 'dsc-panel-desc' }, t('settingsDesc')),
          ),
          body,
        )
      }

      function renderActivePanel() {
        if (tab === 'trash') return renderTrashPanel()
        if (tab === 'history') return renderHistoryPanel()
        if (tab === 'settings') return renderSettingsPanel()
        return renderCleanPanel()
      }

      function renderCleanDialog() {
        if (!confirmOpen) return null
        const chosen = categories.filter((category) => selectedSet.has(category.id) && isSelectable(category))
        const totalBytes = chosen.reduce((sum, category) => sum + (Number(category.bytes) || 0), 0)
        const hasCaution = chosen.some((category) => category.risk !== 'safe')
        const trashRetention = settings?.trashRetentionDays ?? DEFAULT_SETTINGS.trashRetentionDays
        const riskText = hasCaution
          ? settings?.trashCaution === false
            ? t('dialogRisk')
            : t('dialogRiskTrash', { days: trashRetention })
          : null
        const dialog = h(
          'div',
          { className: 'dsc-overlay' },
          h('div', {
            className: 'dsc-mask',
            onClick: () => setConfirmOpen(false),
            'aria-hidden': 'true',
          }),
          h(
            'div',
            {
              className: 'dsc-dialog',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-labelledby': 'dsc-confirm-title',
              'aria-describedby': 'dsc-confirm-desc',
              tabIndex: -1,
              ref: confirmDialogRef,
            },
            h(
              'div',
              { className: 'dsc-dialog-head' },
              h('h3', { className: 'dsc-dialog-title', id: 'dsc-confirm-title' }, t('dialogTitle')),
              h(
                'p',
                { className: 'dsc-dialog-desc', id: 'dsc-confirm-desc' },
                dryRun ? t('dryRunHint') : t('dialogDesc'),
              ),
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
                    category.risk && category.risk !== 'safe'
                      ? h(
                          'span',
                          { className: 'dsc-tag', 'data-risk': category.risk },
                          t(`risk.${category.risk}`),
                        )
                      : null,
                  ),
                  h('span', { className: 'dsc-confirm-size' }, formatBytes(category.bytes)),
                ),
              ),
            ),
            h(
              'p',
              { className: 'dsc-confirm-total' },
              t('dialogTotal', { count: chosen.length, size: formatBytes(totalBytes) }),
            ),
            riskText ? h('p', { className: 'dsc-confirm-warning' }, riskText) : null,
            h(
              'div',
              { className: 'dsc-dialog-actions' },
              h(
                'button',
                {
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
                  className: 'dsc-btn dsc-btn-primary',
                  disabled: chosen.length === 0,
                  onClick: () => performClear(chosen.map((category) => category.id), dryRun),
                },
                dryRun ? t('dialogConfirmPreview') : t('dialogConfirm'),
              ),
            ),
          ),
        )
        return ReactDOM.createPortal(dialog, document.body)
      }

      return h(
        'section',
        {
          className: 'dsc-root',
          'aria-busy': scanning || clearing ? 'true' : 'false',
          'aria-label': t('title'),
        },
        h(
          'div',
          { className: 'dsc-head' },
          h('h2', { className: 'dsc-title', tabIndex: -1 }, t('title')),
          h('p', { className: 'dsc-lede' }, t('lede')),
        ),
        renderTabs(),
        renderActivePanel(),
        renderCleanDialog(),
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
        style.textContent = CSS + CSS_EXTRA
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
