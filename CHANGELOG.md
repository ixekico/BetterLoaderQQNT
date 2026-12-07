# 更新记录

## v0.0.2

- 修复轻量工具箱的「显示消息发送时间」。开关和格式变化会更新已加载的消息，与连续消息合并同时使用时也能显示。
- 官网首页使用独立 QQNT 插件框架的介绍，页脚保留对 LiteLoaderQQNT 的致谢。

已经安装轻量工具箱 2.33.14 的用户，升级框架后用「安装本地插件」重新导入[原版 ZIP](https://github.com/xiyuesaves/lite-tools/releases/download/v2.33.14/lite_tools_v4.zip)。安装器会应用新版适配，继续使用原配置。

## v0.0.1

- 提供 Windows、macOS 和 Linux 的安装脚本，可在支持的 QQNT 安装上启用框架，并提供升级、回退和卸载。
- 在 QQ 设置中提供插件商城及安装、启停和卸载操作。部分插件变更可通过「重载插件」生效。
- 商城和官网优先显示「Telegram 风格聊天」与「防撤回」。Telegram 风格聊天独立提供连续消息合并和浮动头像。
- 改进插件扫描、设置页挂载和加载诊断。可通过安全模式停用插件并恢复框架。

首次安装请阅读[安装指南](betterloader/docs/install.md)。Windows 上使用 QQ 9.9.23-42086 验证过启动和部分插件体验。插件安装和运行结果见[兼容记录](betterloader/verification/market-coverage.md)和[设置页审核](betterloader/verification/plugin-settings-audit.md)。
