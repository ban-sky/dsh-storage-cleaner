# Changelog

## v0.3.0-rc.1 — 2026-12-26

### 新增

- 清理类别从 20 个扩展到 28 个，新增 Bun、Yarn、Cargo、Gradle、Go、pip、Conda 等开发工具缓存，以及谨慎项 Maven 本地仓库。
- 新增设置：排除路径、旧文件天数 `ageDays`、回收站保留天数、历史保留条数、锁重试次数和谨慎项回收站开关。
- 新增谨慎项回收站：`playwright`、`chrome-profile`、`maven-repo` 清理时先移入 `$DSH_HOME/storage-cleaner/trash`，可在界面恢复或清空；过期项目在清理时自动清除。
- 新增清理历史与累计统计：记录手动/自动清理的释放空间、移入回收站空间、跳过数量和各类别结果。
- 新增后台自动清理：可设置磁盘使用率阈值、检查间隔和最小类别大小；默认关闭，仅处理安全类别。
- 新增「仅预览」模式、扫描/清理取消、文件被占用时的重试与跳过报告。
- 设置页新增「清理 / 回收站 / 历史 / 设置」四个页签，支持搜索、排序、分组汇总、全选安全项、进度显示和设置表单。
- 新增 Host 接口 `settings`、`trash`、`history`；`clear` 支持 `dryRun`。
- 新增 GitHub Actions 持续集成与标签发布工作流：自动校验版本、运行测试、构建 tarball 与 `SHA256SUMS`，并将 RC 版本发布到 GitHub Releases 的预发布。
- 文档按平台的路径解析、环境变量覆盖、设置项、回收站、历史、自动清理和发布流程更新。

### 修复与调整

- 修正英文/中文错误码与翻译键不一致的问题（`errorBadRequest` 等改为统一驼峰键）。
- 修正分类默认勾选丢失、清理页标题重复显示的问题。
- 修复请求错误处理被截断导致响应解析和错误映射缺失的问题。
- 谨慎项默认不自动清理；`dsh-trash` 作为旧的已删除会话备份仍按谨慎项确认后直接清理。
- 清理接口遇到非法 JSON、未知类别或非法 `dryRun` 时返回 400。

### 安装

从 Releases 下载 `dsh-storage-cleaner-0.3.0-rc.1.tgz` 并解压，然后执行：

```bash
dsh plugin --profile <profile> add /path/to/dsh-storage-cleaner
```

## v0.2.0-rc.1 — 2026-12-26

### 新增

- 支持 Windows、macOS 和 Linux：按平台与工具约定解析缓存目录。
- 支持常用环境变量覆盖：`DSH_HOME`、`XDG_*`、`PNPM_HOME`、`npm_config_cache`、`UV_CACHE_DIR`、`PUB_CACHE`、`NUGET_PACKAGES`、`NUGET_HTTP_CACHE_PATH`、`ZIG_GLOBAL_CACHE_DIR`、npm devdir、`PLAYWRIGHT_BROWSERS_PATH`。
- Playwright 路径设为 `0` 时跳过该类别。
- 新增跨平台路径解析测试和自包含 Host 安全测试，`npm test` 可直接运行。
- 增加 MIT LICENSE、CHANGELOG 和 GitHub 仓库信息。

### 修复与调整

- node-gyp 默认缓存路径由 `~/.cache/node` 修正为各平台 env-paths 默认路径（如 `~/.cache/node-gyp`、`~/Library/Caches/node-gyp`、`%LOCALAPPDATA%\node-gyp\Cache`）。
- NuGet HTTP 类别收窄为清理 `v3-cache`，不再清理整个 NuGet 目录。
- `clear` 接口收到非法 JSON 时返回 400，而不是 500。
- 文档补充三平台默认路径和覆盖规则。

### 安装

从 Releases 下载 `dsh-storage-cleaner-0.2.0-rc.1.tgz` 并解压，然后执行：

```bash
dsh plugin --profile <profile> add /path/to/dsh-storage-cleaner
```
