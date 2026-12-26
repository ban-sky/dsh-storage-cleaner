# 安装与使用

## 环境

- DSH Web profile（如 `web`）
- Node.js 20 或更高版本
- Node 环境下的 DSH 命令可用
- Windows、macOS 或 Linux

## 安装

当前机器上的 `web` profile 已经安装并启用本插件。要在其他 profile 安装，先准备插件目录：

- 从 GitHub Releases 下载 `dsh-storage-cleaner-<version>.tgz` 并解压，得到 `dsh-storage-cleaner` 目录；或直接使用源码目录。
- 解压后的目录中应包含 `package.json`、`index.js`、`client.js`、`cordis.patch.yml` 等文件。
- 如果使用 Release，建议同时下载 `SHA256SUMS` 并校验 tarball。

然后在终端执行对应平台的命令，把 `<插件目录>` 替换为实际绝对路径：

```bash
# macOS / Linux
dsh plugin --profile <profile> add /path/to/dsh-storage-cleaner
```

```powershell
# Windows PowerShell
dsh plugin --profile <profile> add C:\path\to\dsh-storage-cleaner
```

在 DSH Web 的插件管理器中通过「安装本地 bundle」安装也可以；它会自动写入 profile 依赖并加入 `dsh.profile.bundles`。手工安装后，请确认该 profile 的 `package.json` 的 `dsh.profile.bundles` 数组包含 `dsh-storage-cleaner`。

安装或升级插件的 Client 部分后，刷新 DSH Web 页面即可加载新的设置页。若已启用插件热重载（HMR），插件列表中的更新会尝试直接重载；页面仍建议刷新一次以加载新的 Client 资源。

## 使用

1. 打开 DSH Web，进入「设置 → 存储清理」。
2. 等待首次统计完成，查看磁盘占用和各类别大小。
3. 默认会勾选安全类别；如需释放更多空间，可手动勾选谨慎项。可以先点「仅预览」查看将处理的类别、路径和预计空间。
4. 点击「清理所选」，在确认框中核对列表后确认。清理过程中可以取消；被占用而重试失败的文件会被跳过并报告。
5. 谨慎项默认移入回收站后删除。可在「回收站」页恢复某个项目、清空某个项目或清空全部；安全类别直接永久删除。
6. 「历史」页显示手动和自动清理记录及累计释放统计；「设置」页可配置排除路径、旧文件天数、回收站保留天数、重试次数、历史保留条数和自动清理。
7. 清理完成后会显示释放的空间并自动重新统计。

安全类别之外的操作都会在确认框中明确提示；自动清理默认关闭，启用后只处理安全类别。

## 自动清理

在「设置」页启用「自动清理」后，只要 DSH 进程运行，插件 Host 每 60 秒检查一次是否到达 `intervalMinutes` 指定的检查间隔。检查时会：

- 取得磁盘使用率，只有达到 `thresholdPercent` 才继续；
- 扫描类别，只选择大小不小于 `minCategoryMB` 的安全类别；
- 执行清理并把结果记入历史（触发方式为 `auto`）；
- 不会自动清理谨慎项，也不会在界面上弹确认框。

## 数据位置

插件自身的数据位于 `$DSH_HOME/storage-cleaner`（`$DSH_HOME` 默认 `~/.dsh`）：

- `settings.json`：用户设置
- `history.json`：清理历史与累计统计
- `state.json`：自动清理的上次检查时间
- `trash/`：谨慎项回收站及元数据

卸载插件不会删除这个数据目录；如需彻底移除，请手动删除 `$DSH_HOME/storage-cleaner`。卸载不会恢复已经清理的缓存，也不会修改会话或附件。

## 接口

Host 部分注册了以下同源接口，供设置页调用：

- `POST /api/storage-cleaner/scan`：统计磁盘和类别大小。
- `POST /api/storage-cleaner/clear`：请求体为 `{"ids":["dsh-request-cache"],"dryRun":false}`；`ids` 必须是唯一的固定类别 ID，`dryRun` 为 true 时只返回预计释放/移入回收站的空间，不执行删除。
- `POST /api/storage-cleaner/settings`：无请求体时读取设置；请求体为 `{"settings":{...}}` 时合并并保存设置。
- `POST /api/storage-cleaner/trash`：`{"action":"list"}` 列出回收站；`{"action":"restore","entryId":"..."}` 恢复；`{"action":"empty"}` 清空全部，或带 `entryId` 清空单个项目。
- `POST /api/storage-cleaner/history`：`{"action":"list"}` 返回历史与统计；`{"action":"clear"}` 清空历史记录（保留累计统计）。

`clear` 返回每个类别的处理结果，包括 `reclaimed`（直接释放）、`moved`（移入回收站）、`skippedCount`/`skipped`（被占用而跳过的文件）、`trashId` 和错误信息。取消请求通过 AbortSignal 传递，对应路由返回取消状态。

## 卸载

在插件管理器中停用并移除 `dsh-storage-cleaner`，或在 profile 中执行：

```bash
dsh plugin --profile <profile> remove dsh-storage-cleaner
```

并从 `dsh.profile.bundles` 中移除 `dsh-storage-cleaner`。
