# 静态部署

官网没有后端、数据库或 CDN 依赖。先在本机确认交付物，再选服务器。以下步骤准备文件，不发布网站。

## 生成交付物

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
~~~

`dist/downloads/` 中是核心 ZIP、维护插件 ZIP、项目源码和下载索引。`dist/site/` 是构建的站点，链接采用相对路径，可放在域名根目录或现有站点的子目录。`dist/site-bundle.zip` 是已回读校验的静态站点压缩包，入口 index.html 在包根。它不包含依赖缓存、真实 QQ 数据或本地生成的社区 ZIP。

核心 ZIP 包含三种启动脚本。Windows 运行 `Install.cmd`，Linux 运行 `Install.sh`，macOS 打开 `Install.command`。Windows 和 POSIX 安装器共用发行文件清单，ZIP 保留两个 Unix 入口的执行权限。Linux 和 macOS 的原版 QQ 接入通过原子切换入口完成，版本和数据目录在 QQ 应用以外保存。

## 本地预览

在项目目录运行 `pnpm preview`，打开 http://127.0.0.1:4173/ 。保持终端开启，按 Ctrl+C 停止。没有 Node 的机器也可以用普通本地静态服务器托管解压后的文件。

## 运行社区插件市场

在仓库的 Settings → Pages 将发布源设为 GitHub Actions，部署环境 `github-pages` 只允许默认分支。为默认分支启用规则：必须通过 PR、获得维护者批准、通过 `Validate plugin submissions`，新提交使旧批准失效，并限制绕过规则。需要指定审核人时，可在 CODEOWNERS 将市场目录和发布工作流指定给实际维护团队，要求代码所有者批准。

开发者在 PR 中提交 ZIP 和来源资料。维护者核对原包与指定源码、许可和入口。合并到默认分支后，`Plugin market` 工作流发布官网、市场索引和投稿 ZIP。已锁定作者发行地址的历史插件由客户端直接向 GitHub 下载，修改锁定记录的 PR 会触发完整的市场安装验证。发行包使用当前 Pages 地址，支持仓库子路径与自定义域名。下架 PR 发布后，索引移除该版本。

首发推送后，先确认 `Verify BetterLoader` 在 Windows、Linux、macOS 上通过，再配置 Pages 和 `github-pages` 环境。运行 `Plugin market` 首次部署，核对公开首页、框架 ZIP 与商城索引。开放 Issues 前可在仓库设置里启用私密漏洞报告。

本地预览可在构建前将 `BETTERLOADER_MARKET_URL` 设为 `http://127.0.0.1:4173/marketplace/`，运行 `pnpm build` 后用 `pnpm preview` 提供同一份静态站点。

已安装 beta.8 的本机 QQ 可以使用兼容预览。运行 `node tools/check-market-installs.cjs --cache-for-preview` 验证并缓存当前版本的 ZIP，再运行 `node tools/preview.mjs 4173 --legacy-market-cache`。预览仅监听回环地址，缓存位于 `dist/private-market-cache/`，与 Pages 发布目录分开。市场索引变化后需要重新验证缓存。

## 上线之前

1. 在独立测试账号和数据目录记录 QQ 完整构建号、系统、Electron 版本。验证冷启动、设置页、安装、禁用、升级回退和安全模式，再决定适用版本。
2. 核对维护包及通过 PR 上架的社区 ZIP。官网目录里的其他社区项目仍提供来源和配方。
3. 确认域名、子路径、目标目录和上一版备份。将新版本放在独立版本目录，切换前检查首页、插件详情、ZIP 下载和移动端布局。回退时切回旧目录，不覆盖用户数据。

HTML 和没有内容哈希的 CSS/JS 适合再验证缓存；不要给它们设置长期 immutable。服务器应正确返回 HTML、CSS、JavaScript、SVG 和 ZIP 的 MIME 类型。
