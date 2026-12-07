# BetterLoaderQQNT

BetterLoader 是独立的 QQNT 插件框架，支持 v4 插件清单。下载并解压核心 ZIP，Windows 打开 `Install.cmd`，Linux 运行 `sh ./Install.sh`，macOS 打开 `Install.command`。脚本自动查找原版 QQ 并配置入口，升级、回退和卸载保留插件与配置。[安装指南](docs/install.md)

## 在本地使用

使用 Node.js 22.12+、pnpm 11.19.0。在本目录执行：

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm preview
~~~

预览地址是 http://127.0.0.1:4173/ 。开发验证用 `pnpm verify`；浏览器测试使用本机 Edge 或 Playwright Chromium。Linux 首次运行可用 `pnpm exec playwright install chromium` 单独安装测试浏览器。

开发者通过 [GitHub PR 投稿插件](marketplace/README.md)。维护者审核合并后，GitHub Pages 发布市场索引和原包，用户可以在 QQ 设置内一键安装。

[插件市场安装覆盖表](verification/market-coverage.md) 按项目列出已经通过下载、安装和重启扫描的版本，以及尚待适配的原因。

[Euphony 和 Chronocat 原版验收](verification/original-runtime.md) 记录两组原包的依赖与运行结果，分功能包单独统计。

- [使用、导入与回退](docs/user.md)
- [社区插件市场与投稿审核](docs/deployment.md#运行社区插件市场)
- [开发一个 v4 插件](docs/developer.md)
- [准备静态站与上线核对](docs/deployment.md)

## 工作区

`src/` 是框架，`plugins/` 里每个目录都是独立的维护插件，`examples/` 提供最小示例。`catalog/sources.json` 保存上游清单快照；`catalog/pack-locks.json` 只锁定实际打开并校验过的第三方 ZIP。构建不访问 GitHub。

`dist/downloads/` 含可分发的核心与维护插件，`dist/site/` 是官网和静态市场。单独放在 `local-packages/` 的社区包只用于本地核验，不随官网发布。运行 `node tools/check-community.cjs` 可对本地锁定包重跑暂存与扫描。

## 致谢

感谢 [LiteLoaderQQNT](https://github.com/LiteLoaderQQNT/LiteLoaderQQNT) 项目及其贡献者。框架保留相关 MIT 许可和版权声明。每个维护插件各自附有 LICENSE、NOTICE、UPSTREAM 和使用说明。
