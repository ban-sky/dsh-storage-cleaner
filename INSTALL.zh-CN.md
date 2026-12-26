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

安装或升级插件的 Client 部分后，刷新 DSH Web 页面即可加载新的设置页。

## 使用

1. 打开 DSH Web，进入「设置 → 存储清理」。
2. 等待首次统计完成，查看磁盘占用和各类别大小。
3. 默认会勾选安全类别；如需释放更多空间，可手动勾选谨慎项。
4. 点击「清理所选」，在确认框中核对列表后确认。
5. 清理完成后会显示释放的空间并自动重新统计。

扫描只读取大小，不会删除文件。清理只在确认后执行，并按类别依次请求；某个类别失败时会继续处理其余类别并报告失败项。

## 接口

Host 部分注册了以下同源接口，供设置页调用：

- `POST /api/storage-cleaner/scan`：统计磁盘和类别大小。
- `POST /api/storage-cleaner/clear`：请求体为 `{"ids":["dsh-request-cache"]}`，只接受固定类别 ID。

## 卸载

在插件管理器中停用并移除 `dsh-storage-cleaner`，或在 profile 中执行：

```bash
dsh plugin --profile <profile> remove dsh-storage-cleaner
```

并从 `dsh.profile.bundles` 中移除 `dsh-storage-cleaner`。卸载插件不会删除它已经清理的缓存，也不会修改会话或附件。
