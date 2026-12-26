# dsh-storage-cleaner

在 DSH Web 的「设置 → 存储清理」中清理可重新生成的缓存、开发工具缓存和过期的临时文件，释放磁盘空间。支持 **Windows、macOS 和 Linux**。

当前预发布版本：`0.3.0-rc.1`。

## 功能

- 统计磁盘占用和 **28 个清理类别**的大小，按「DSH 缓存 / 开发工具缓存 / 临时文件与旧日志 / 谨慎清理」分组展示，支持搜索、按大小或名称排序，以及分组汇总。
- 根据操作系统、XDG 目录和工具环境变量解析各平台默认缓存位置，只列出实际存在的目标。
- 安全类别默认选中；`playwright`、`chrome-profile`、`maven-repo`、`dsh-trash` 标记为谨慎项，**永不默认选中**。
- 清理前可先执行「仅预览」，再在确认框中核对类别、路径和预计释放空间；支持取消扫描和清理。
- 清理遇到被占用的文件时按 `lockRetries` 重试，仍失败则跳过并在结果中报告，不会中断其余类别。
- 除 `dsh-trash` 外的谨慎项默认移入插件自己的回收站，可在「回收站」页恢复或清空；安全类别直接永久删除。
- 支持排除路径、按天清理旧临时文件/日志、自动清理（磁盘使用率阈值、检查间隔、最小类别大小）。
- 「历史」页显示手动/自动清理记录、累计释放空间、累计移入回收站空间和最近清理时间。
- 支持中文和英文界面。不会触碰会话记录、附件、凭据、项目文件或 profile 的 `node_modules`。

## 清理范围

`$DSH_HOME` 未设置时默认为 `~/.dsh`。下表列出各平台常见默认路径；环境变量列给出优先覆盖项。插件会为每个类别合并多个目标（例如 Cargo 的 registry 与 git 缓存、Conda 的多个 pkgs 目录）。

| 分组 | 类别 | 默认路径（Linux / macOS / Windows） | 覆盖项 |
| --- | --- | --- | --- |
| DSH 缓存 | 请求图片缓存 | `$DSH_HOME/cache` | `DSH_HOME` |
| DSH 缓存 | 会话投影缓存 | `$DSH_HOME/storages/session_projcache` | `DSH_HOME` |
| 开发工具缓存 | pnpm 全局包存储 | Linux `~/.local/share/pnpm/store`；macOS `~/Library/pnpm/store`；Windows `%LOCALAPPDATA%\pnpm\store` | `PNPM_HOME`、`XDG_DATA_HOME` |
| 开发工具缓存 | pnpm 元数据缓存 | Linux `~/.cache/pnpm`；macOS `~/Library/Caches/pnpm`；Windows `%LOCALAPPDATA%\pnpm-cache` | `XDG_CACHE_HOME` |
| 开发工具缓存 | npx 临时安装 | Linux/macOS `<npm-cache>/_npx`；Windows `%LOCALAPPDATA%\npm-cache\_npx` | `npm_config_cache`、`NPM_CONFIG_CACHE` |
| 开发工具缓存 | npm 下载缓存 | Linux/macOS `<npm-cache>/_cacache`；Windows `%LOCALAPPDATA%\npm-cache\_cacache` | `npm_config_cache`、`NPM_CONFIG_CACHE` |
| 开发工具缓存 | uv 缓存 | Linux `~/.cache/uv`；macOS `~/Library/Caches/uv`；Windows `%LOCALAPPDATA%\uv\cache` | `UV_CACHE_DIR`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Dart / Flutter 包缓存 | Linux/macOS `~/.pub-cache/hosted`；Windows `%LOCALAPPDATA%\Pub\Cache\hosted` | `PUB_CACHE` |
| 开发工具缓存 | NuGet 包缓存 | 所有平台 `~/.nuget/packages` | `NUGET_PACKAGES` |
| 开发工具缓存 | NuGet HTTP 缓存 | Linux/macOS `~/.local/share/NuGet/v3-cache`；Windows `%LOCALAPPDATA%\NuGet\v3-cache` | `NUGET_HTTP_CACHE_PATH` |
| 开发工具缓存 | Zig 缓存 | Linux `~/.cache/zig`；macOS `~/Library/Caches/zig`；Windows `%LOCALAPPDATA%\zig` | `ZIG_GLOBAL_CACHE_DIR`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Node 编译缓存 | Linux `~/.cache/node-gyp`；macOS `~/Library/Caches/node-gyp`；Windows `%LOCALAPPDATA%\node-gyp\Cache` | npm devdir 配置、`XDG_CACHE_HOME` |
| 开发工具缓存 | Dart 分析服务缓存 | 所有平台 `~/.dartServer` | — |
| 开发工具缓存 | 无头 Chrome 缓存 | Linux `~/.cache/google-chrome-for-testing-headless`；macOS `~/Library/Caches/google-chrome-for-testing-headless`；Windows `%LOCALAPPDATA%\google-chrome-for-testing-headless` | `XDG_CACHE_HOME` |
| 开发工具缓存 | Bun 安装缓存 | 所有平台 `~/.bun/install/cache` | `BUN_INSTALL_CACHE_DIR` |
| 开发工具缓存 | Yarn 缓存 | Linux `~/.cache/yarn`；macOS `~/Library/Caches/Yarn`；Windows `%LOCALAPPDATA%\Yarn\Cache` | `YARN_CACHE_FOLDER`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Cargo 缓存 | `$CARGO_HOME`/`~/.cargo` 下的 `registry/cache`、`registry/src`、`git/db`、`git/checkouts` | `CARGO_HOME` |
| 开发工具缓存 | Gradle 缓存 | `$GRADLE_USER_HOME`/`~/.gradle` 下的 `caches`、`wrapper/dists` | `GRADLE_USER_HOME` |
| 开发工具缓存 | Go 模块与构建缓存 | `GOMODCACHE`/`GOPATH/pkg/mod`/`~/go/pkg/mod`，以及平台缓存目录下的 `go-build` | `GOMODCACHE`、`GOPATH`、`GOCACHE`、`XDG_CACHE_HOME` |
| 开发工具缓存 | pip 缓存 | Linux `~/.cache/pip`；macOS `~/Library/Caches/pip`；Windows `%LOCALAPPDATA%\pip\Cache` | `PIP_CACHE_DIR`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Conda / Mamba 包缓存 | 从 `CONDA_PKGS_DIRS`、`CONDA_EXE`、`MAMBA_ROOT_PREFIX` 和常见安装目录发现的 `pkgs` 目录 | `CONDA_PKGS_DIRS`、`CONDA_EXE`、`MAMBA_ROOT_PREFIX` |
| 临时文件与旧日志 | DSH 临时文件 | `$DSH_HOME/tmp`（仅早于 `ageDays` 天，默认 7 天） | `DSH_HOME` |
| 临时文件与旧日志 | DSH 旧日志 | `$DSH_HOME/logs` 及 profile 的 `.plugin-manager/logs`（仅早于 `ageDays` 天） | `DSH_HOME` |
| 临时文件与旧日志 | billion-context 旧日志 | `$XDG_STATE_HOME/billion-context/bili.log.archive` 或 `~/.local/state/billion-context/bili.log.archive` | `XDG_STATE_HOME` |
| 谨慎清理 | Playwright 浏览器 | Linux `~/.cache/ms-playwright`；macOS `~/Library/Caches/ms-playwright`；Windows `%LOCALAPPDATA%\ms-playwright` | `PLAYWRIGHT_BROWSERS_PATH`、`XDG_CACHE_HOME` |
| 谨慎清理 | 无头 Chrome 配置 | Linux `~/.config/google-chrome-for-testing-headless`；macOS `~/Library/Application Support/google-chrome-for-testing-headless`；Windows `%APPDATA%\google-chrome-for-testing-headless` | `XDG_CONFIG_HOME` |
| 谨慎清理 | Maven 本地仓库 | `~/.m2/repository` | `M2_REPO`、`MAVEN_REPO_LOCAL` |
| 谨慎清理 | 已删除会话的备份 | `$DSH_HOME/dsh-delete-session-trash` | `DSH_HOME` |

补充说明：

- Windows 下 `%LOCALAPPDATA%` 默认为 `%USERPROFILE%\AppData\Local`，`%APPDATA%` 默认为 `%USERPROFILE%\AppData\Roaming`；Windows 环境变量名大小写不敏感。
- 环境变量路径支持 `~/` 开头；相对路径按当前进程工作目录解析。排除路径中的相对路径则按用户主目录解析。
- 若 `PLAYWRIGHT_BROWSERS_PATH` 设为 `0`，`playwright` 类别不会扫描或删除任何目录。
- `dsh-logs` 的 profile 旧日志按 `.plugin-manager/logs` 逐 profile 发现，不包含 profile 的 `node_modules`。
- Conda 类别找到不存在的候选路径时会自动忽略，只统计实际存在的目录。

## 设置

设置页的选项保存在 `$DSH_HOME/storage-cleaner/settings.json`：

| 设置 | 默认值 | 范围/说明 |
| --- | --- | --- |
| `excludePaths` | `[]` | 最多 100 条，每条最多 1024 字符；匹配的路径及其子目录不参与统计和清理 |
| `ageDays` | `7` | 1–3650；`dsh-temp` 与 `dsh-logs` 只清理早于该天数的文件 |
| `trashCaution` | `true` | 谨慎项（除 `dsh-trash`）清理前移入回收站 |
| `trashRetentionDays` | `14` | 1–365；回收站项目的保留天数，过期在清理时自动清除 |
| `historyLimit` | `50` | 5–500；保留的历史记录条数 |
| `lockRetries` | `3` | 0–10；遇到文件被占用时的重试次数 |
| `autoClean.enabled` | `false` | 是否启用自动清理 |
| `autoClean.thresholdPercent` | `85` | 0–100；磁盘使用率达到该百分比才执行 |
| `autoClean.intervalMinutes` | `360` | 5–10080；两次自动检查的最小间隔（分钟） |
| `autoClean.minCategoryMB` | `10` | 0–1048576；自动清理只处理不小于该大小（MB）的安全类别 |

自动清理在插件 Host 运行时每 60 秒检查一次，只有距离上次检查超过 `intervalMinutes` 且磁盘使用率达到阈值、同时存在大小不小于 `minCategoryMB` 的安全类别时才执行。它在后台清理安全类别，不处理谨慎项，不会弹出确认框；结果会记入历史（触发方式为 `auto`）。

## 回收站与历史

- 回收站目录：`$DSH_HOME/storage-cleaner/trash`。谨慎项清理后保留原文件，可以恢复或清空；恢复时如果原路径已存在冲突，不会覆盖现有文件，并在结果中报告失败项。
- 历史文件：`$DSH_HOME/storage-cleaner/history.json`。保存最近记录和累计统计（运行次数、累计释放、累计移入回收站、最近一次时间）。
- 自动检查状态：`$DSH_HOME/storage-cleaner/state.json`。
- 这些是插件自身的数据。卸载插件不会删除上述数据目录；如需彻底移除，请手动删除 `$DSH_HOME/storage-cleaner`。卸载也不会恢复已经清理的缓存。

## 安全说明

- 清理只操作上表中的固定类别，不接受任意路径参数。
- 任何目标都必须位于用户主目录或 `DSH_HOME` 之下；如果环境变量或配置把路径指向别处，扫描、清理或恢复会拒绝该目标。
- 不跟随符号链接；被排除的路径及其子路径会被跳过。
- 安全类别删除是永久的，缓存会在需要时重新生成。谨慎项默认进入回收站；`dsh-trash` 是旧的已删除会话备份，按谨慎项处理但直接永久删除。
- `pnpm-store` 若被项目以符号链接引用，清理后可能需要重新安装依赖；硬链接或重叠路径也可能让实际释放空间小于显示值。
- `playwright`、`chrome-profile`、`maven-repo`、`dsh-trash` 包含不能自动重建的数据，请确认后再清理。
- 被占用而无法删除的文件会被跳过并报告，不会被强行终止相关进程。

## 开发

```bash
node --check index.js
node --check client.js
npm test
```

`npm test` 覆盖平台路径解析（Linux / macOS / Windows 的模拟环境）和 Host 路由的安全行为，不依赖额外 npm 包；同时会检查 Host 与 Client 的语法。

插件由 Host 部分（`index.js`，提供扫描、清理、设置、回收站、历史接口）和 Client 部分（`client.js`，通过 `__ModuleLoader__` 注册设置页）组成。

GitHub Actions：

- `.github/workflows/ci.yml`：推送与 Pull Request 时运行语法检查和测试。
- `.github/workflows/release.yml`：推送 `v*` 标签时校验标签版本与 `package.json` 一致，运行测试，构建 `dsh-storage-cleaner-<version>.tgz` 和校验文件，并发布 GitHub Release；版本号包含 `-` 时标记为预发布。

发布新 RC 的步骤：

```bash
# 1. 修改 package.json 的 version（例如 0.3.0-rc.1）并更新 CHANGELOG
# 2. 运行测试
npm test
# 3. 提交并推送，然后推送标签
git add . && git commit -m "release: v0.3.0-rc.1"
git tag v0.3.0-rc.1
git push origin main --tags
```

安装与卸载见 [INSTALL.zh-CN.md](./INSTALL.zh-CN.md)。
