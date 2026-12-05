# 参与 BetterLoaderQQNT

- [报告问题](https://github.com/ixekico/BetterLoaderQQNT/issues/new/choose)时，填写 BetterLoader 版本、QQ 完整构建号、系统和复现步骤。附与问题相关的脱敏日志。
- 修改框架或官网时，在 PR 里说明用户能看到的变化、复现步骤和验证结果。较大的改动可以先通过 Issue 讨论。
- 提交、更新或下架插件时，按[市场投稿指南](betterloader/marketplace/README.md)准备安装包和来源信息。审核合并后，插件通过官网和 QQ 商城分发。

## 本地验证

使用 Node.js 22.12+ 和 pnpm 11.19.0，从仓库根目录运行：

~~~sh
cd betterloader
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
~~~

首次运行前可执行 `pnpm exec playwright install chromium`。Linux 如缺少浏览器系统依赖，运行 `pnpm exec playwright install --with-deps chromium`。Windows 默认使用系统 Edge，也可将 `BROWSER_CHANNEL` 设为 `chromium`。

安全问题按[安全政策](SECURITY.md)报告。参与 Issue、PR 和评审时请遵守[社区行为准则](CODE_OF_CONDUCT.md)。
