<p align="center">
  <img src="betterloader/src/common/static/layers.svg" width="52" height="52" alt="">
</p>

<h1 align="center">BetterLoaderQQNT</h1>

<p align="center">
  <a href="betterloader/package.json"><img src=".github/readme/badge-version.svg" alt="版本 v0.0.1"></a>
  <a href="https://github.com/ixekico/BetterLoaderQQNT/actions/workflows/syntax-check.yml"><img src="https://github.com/ixekico/BetterLoaderQQNT/actions/workflows/syntax-check.yml/badge.svg" alt="持续集成：GitHub Actions"></a>
  <a href="LICENSE"><img src=".github/readme/badge-license.svg" alt="许可证：MIT"></a>
  <a href="betterloader/docs/install.md"><img src=".github/readme/badge-platform.svg" alt="支持 Windows、macOS 和 Linux"></a>
</p>

<p align="center">独立的 QQNT 插件框架。在 QQ 设置里安装、启停和管理插件。</p>

<p align="center">
  <strong><a href="https://ixekico.github.io/BetterLoaderQQNT/">官网与下载</a></strong>
  &nbsp;·&nbsp; <a href="https://ixekico.github.io/BetterLoaderQQNT/plugins/index.html">浏览插件</a>
  &nbsp;·&nbsp; <a href="betterloader/docs/install.md">安装指南</a>
  &nbsp;·&nbsp; <a href="betterloader/marketplace/README.md">提交插件</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/market-dark.webp">
    <img src=".github/readme/market-light.webp" width="796" alt="QQ 设置中的 BetterLoader 插件市场：在主题美化分类搜索 CSS，可以安装自定义 CSS 或 Transitio。">
  </picture>
</p>

## 安装到 QQ

从[官网下载框架 ZIP](https://ixekico.github.io/BetterLoaderQQNT/)，完整解压，正常退出 QQ，然后运行对应系统的安装脚本。

| Windows | macOS | Linux |
| --- | --- | --- |
| 双击 `Install.cmd` | 双击 `Install.command` | 在解压目录运行 `sh ./Install.sh` |

重新打开 QQ，进入 **设置 → BetterLoaderQQNT → 插件市场**。按用途或关键词找到插件，点击 **安装**，下次启动 QQ 时生效。已有插件 ZIP 或本地开发目录，也可以从 **安装本地插件** 导入。

## 管理插件

- **已安装** 可以单独启停插件。卸载时选择「保留数据」，下次安装可继续使用原配置。
- **重载插件** 可以刷新窗口，应用界面和预加载插件的变更。涉及主进程时会列出需要重启 QQ 的插件。
- **诊断与恢复** 可以查看加载错误、取消待生效操作，有备份时也可以回退插件版本。
- **从 LiteLoaderQQNT 迁移** 可以沿用原来的插件目录和配置。操作步骤见[安装指南](betterloader/docs/install.md)，具体插件的安装结果见[兼容记录](betterloader/verification/market-coverage.md)。

## 开发与贡献

[贡献指南](CONTRIBUTING.md) · [社区行为准则](CODE_OF_CONDUCT.md) · [安全政策](SECURITY.md) · [更新记录](CHANGELOG.md)

第一次写插件，可以从 [Hello BetterLoader 示例](betterloader/examples/hello-plugin/)开始。它演示了如何在 QQ 设置中添加一个按钮，并保存点击次数。[插件开发指南](betterloader/docs/developer.md)

发布插件时，把插件 ZIP 和来源信息通过 PR 提交到市场。维护者审核合并后，用户刷新市场即可看到新版本。[市场投稿指南](betterloader/marketplace/README.md)

<details>
<summary>构建框架与官网</summary>

本地构建使用 Node.js 22.12+ 和 pnpm 11.19.0。以下命令从仓库根目录启动官网预览。

```sh
cd betterloader
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm preview
```

打开终端显示的预览地址。运行 `pnpm verify` 可执行完整验证。[构建说明](betterloader/README.md) · [部署官网](betterloader/docs/deployment.md) · [架构地图](engineering/architecture.md) · [治理记录](engineering/progress.md) · [任务池](engineering/backlog.md)

</details>

## 许可证

框架使用 [MIT 许可证](LICENSE)，各插件的许可证见对应插件目录。

## 致谢

感谢 [LiteLoaderQQNT](https://github.com/LiteLoaderQQNT/LiteLoaderQQNT) 项目及其贡献者。BetterLoader 保留对 v4 插件清单的兼容。
