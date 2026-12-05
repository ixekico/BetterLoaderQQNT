# 通过 PR 投稿插件

分功能适配包使用独立标识，在 `listing.json` 用 `variantOf` 指向同一来源项目的原插件。安装器按清单中的实际依赖排队。已实现的消息与媒体接口见 [Euphony 和 Chronocat 的本地适配](adaptations/dependency-ports.md)。

1. Fork 本仓库，在 `betterloader/marketplace/plugins/<slug>/` 中加入 `plugin.zip` 和 `listing.json`。ZIP 使用希望分发给用户的原包，包内提供 v4 清单和全部入口。
2. 在 `listing.json` 填写源码仓库、这份 ZIP 对应的完整 Git 提交号、版本和分类。例如：

   ```json
   {
     "repository": "owner/plugin-repository",
     "revision": "0123456789abcdef0123456789abcdef01234567",
     "version": "1.0.0",
     "category": "productivity"
   }
   ```

   目录名和版本须与 ZIP 清单一致。分类可选 `theme`、`interface`、`chat`、`media`、`productivity`、`development`。名称、用途、作者、平台和依赖直接读取清单。
3. 向本仓库默认分支发起 PR，附上对应版本的源码和发行记录，说明用途与变更。可在 `betterloader/` 运行 `pnpm market:check` 预检。审核反馈和上架进度都在这条 PR 里。
4. 维护者核对仓库归属、许可、入口和实际 ZIP，批准并合并。Pages 发布完成后，用户在 QQ 内刷新「插件市场」即可安装这一份 ZIP。

更新时在原目录替换 ZIP 并提升版本号。下架时移除 `plugin.zip`，在原 `listing.json` 增加 `"withdrawn": true`，保留标识、仓库和版本。重新上架使用新版本。

历史目录中已有官方发行包的项目在 `catalog/market-sources.json` 固定下载地址、大小和内容摘要。客户端从作者的 GitHub Release 或指定提交下载。维护者可通过同一仓库的 PR 上架适配版或下架该项目。构建后运行 `pnpm verify:market` 会逐项下载，在独立临时目录中安装、应用待办并重新扫描。

Transitio 和 pURLfy 的原地址已失效，锁定的是 GitHub fork 网络中由原作者提交的版本。仓库迁移也记录实际发行地址。变更来源时需重新核对项目归属和原包。背景插件及自定义气泡的本地适配保留上游许可证，改动见 `marketplace/adaptations/`。

一部分旧版的设置修复保存在 `src/core/legacy-settings/`。安装器先验证原包，再按插件版本、文件长度和摘要匹配本地修复，在同一个暂存目录内完成修改。带入口校验清单的包以及开发者自行编辑过目标文件的版本沿用其原实现。目录扫描不执行补丁。
