# 插件设置页审核

2026-12-04 · BetterLoaderQQNT 0.0.1 · Windows · QQ 9.9.23-42086 · Electron 37.1.0

逐个校验了 70 个市场包。69 个可在空 profile 安装并扫描。消息聚合需要原版 Euphony，空 profile 的安装会在下载前停止；预装已核对的 1.1.1 原包后，安装、依赖顺序和停用宿主时的阻断均通过。

45 个包提供可见设置页。隔离窗口加载插件自己的渲染代码和设置文件，使用内存数据代替账户、网络和原生服务。修复代码和补齐测试接口后，45 页全部显示，本轮未记录脚本异常。另有 25 个包没有设置界面，其中包括 7 个没有渲染入口的包，以及 3 个原先导出空设置函数的包。插件业务功能的账号验收单独记录。

## 轻量工具箱

本机 2.33.14 的通用配置文件尚未创建，账号配置映射为空。旧主进程初始返回空对象，原设置页读到 options.debug.console 时即报错。第一次审核后来发送了配置更新，本次让账号配置从头到尾都不就绪。已运行的 QQ 进程和重新启动的主进程分别测试了打开“功能”、修改搜索地址、磁盘回读，以及新窗口显示保存值。用户已在本机确认重开设置后看到功能项。

新版由工具箱主进程按需选取通用配置。仍在运行的旧主进程由设置页使用同一份配置文件。已有账号独立配置时沿用插件原有存储。QQ 的字体权限和可选账号接口单独处理。可使用官方 Electron 37.1.0 运行 tests/fixtures/toolbox-settings/main.cjs，传入原版 lite_tools_v4.zip。参数 --original 复现旧版，--running-main 检查运行中升级，--saved-config 测试已有偏好和额外字段，省略参数检查新配置。

### 工具箱原有的 16 个“❌”

工具箱作者在 2.33.14 的 release.md 中将 16 个标题标为新版布局暂不兼容。外观规则在聊天路由生效，关闭开关后撤销。设置页收到聊天窗口的实际样式或交互反馈后，才会移除对应标记。窗口间只传功能名称和刷新通知。

| 范围 | 已执行的检查 |
| --- | --- |
| 会话列表仅显示头像、侧栏小红点 | QQ 9.9.23-42086 的真实主窗口两次启动都匹配了 32 个列表文字节点，分别匹配 13 个和 12 个徽标节点。应用规则后这些节点隐藏，取样后同步恢复原样。 |
| 头像浮动 | 用户在本机独立聊天窗确认了跨消息跟随和组首停止。双窗口另外核对单条长消息滚动及头像置底。 |
| VIP 昵称、等级头衔、自定义头衔、所有头衔 | 双窗口核对文字填充色和对应头衔的隐藏与恢复，普通正文标签继续显示。实机样式取样时没有对应的 VIP 或头衔元素。 |
| 禁用表情推荐、禁用 GIF 热图 | 双窗口核对各自目标的显示和恢复，保留其他表情标签。 |
| 阻止拖拽多选、侧键返回 | 从空白背景开始拖拽时阻止框选，正文内拖动保留；鼠标侧键只点击可见、可用的返回列表按钮。 |
| 完整未读数、窄窗口保留两栏 | 使用徽标的完整可访问数字。只有“99+”时保持 QQ 原显示。窄窗口中聊天面板仍在文档内时，双栏可同时显示。 |
| 右键菜单整组、关键词提醒、查看撤回消息 | 暂留上游标记。菜单含图片搜索和消息转图等多种操作，后两项另需消息事件或原文。 |

### 连续消息合并与 Esc

合并消息与防撤回 0.3.0 同时启用时，带“已撤回”标记的气泡在下方留出独立空间。用原插件生成的样式验证了标记位于气泡或外层容器、阴影开启或关闭、两种字号的 8 种组合。标记与下一条气泡之间至少有 4 个 CSS 像素；移除标记后恢复紧凑间距。

视频和文字使用同一套分组规则。本机 QQ 独立聊天窗里，用户确认同一发送者的视频及紧随其后的文字只显示一个头像。浏览器回归还检查文字接视频、连续视频、不同发送者、真正的时间分隔条、播放器内部的分隔控件，以及复用消息行后重新分组。使用合成视频实测播放、暂停和撤销分组后的播放器尺寸。

连续消息合并可以在关闭头像浮动时开启。双窗口用两组不同发送者和两条无标识的同名样本核对分组，又把一个已渲染的列表项复用给另一发送者，分别检查分组边界、保留时间、正文可见性和关闭后的恢复。新逻辑只比较当前渲染列表的发送者标识，不记录消息。

用户在本机 QQ 独立聊天窗确认连续气泡已分组，从末条往上滚时头像会跟随，到组首停下。渲染测试覆盖每条消息各有定位容器的列表，检查组首昵称、组尾头像、左右气泡内侧圆角和组内间距。跨屏测试还覆盖切换发送者、替换虚拟列表项、点击浮动头像和关闭浮动，核对当前组可见头像数量、距滚动区下沿的位置、原头像点击目标和列表总高度。

Esc 守卫在其他窗口回调前注册。独立 Electron 窗口分别验证普通 Esc 触发关闭时保留窗口，输入法组合键、修饰键和可见弹窗继续处理键盘事件，关闭保护后可正常关闭窗口。本机按用户选择开启了合并和 Esc，重启后回读两项均为 true，8 个原插件的启动清单中框架诊断为零。此次实机样本里没有消息行，也没有观察到 Esc 触发。

## 逐包结果

“可重载”指包本身仅有窗口入口。实际操作还会检查依赖、同批变更和数据清理。“主进程”指变更此包通常需要重启 QQ。四个独立标识的分功能包按各自发行物记录。

| 插件 | 版本 | 检查结果 | 变更方式 |
| --- | --- | --- |
| ESC 快捷键 <code>LiteLoaderQQNT-Esc-Shortcut-Key</code> | 0.3.0-beta.3 | 已显示 | 主进程 |
| QQ 纯享模式 <code>brevity-btn</code> | 1.1.0-beta.3 | 已显示 | 可重载 |
| 自定义 CSS <code>custom_css</code> | 0.2.0-beta.3 | 已显示 | 可重载 |
| MSpring Theme <code>mspring-theme</code> | 2.1.1-beta.3 | 已显示 | 主进程 |
| 离线二维码识别 <code>qr_code</code> | 1.4.0-beta.3 | 已显示 | 可重载 |
| 窗口置顶 <code>window_on_top</code> | 0.2.0-beta.3 | 已显示 | 主进程 |
| 背景插件 <code>background_plugin</code> | 0.2.24-betterloader.1 | 已显示，使用合成配置核对接口。 | 主进程 |
| Chronocat · 本地引擎宿主 <code>chronocat-local-engines</code>（分功能包） | 0.2.19-local.1 | 无渲染入口 | 主进程 |
| Chronocat Media · WAV 转 SILK <code>chronocat-media-local</code>（分功能包） | 0.2.19-wav.1 | 已显示 | 主进程 |
| 自定义聊天气泡 <code>custom_msgbub</code> | 0.1.0-pre.betterloader.1 | 已显示 | 可重载 |
| 歪比巴卜 · 文本编解码 <code>eencode-text</code>（分功能包） | 2.1.4-text.1 | 已显示 | 可重载 |
| Euphony · 本地消息模型 <code>euphony-message-model</code>（分功能包） | 1.1.1-local.1 | 无设置入口 | 可重载 |
| Transitio <code>transitio</code> | 1.1.3 | 已显示。未安装可选 PluginStore 时使用原有链接。 | 主进程 |
| 轻量工具箱 <code>lite_tools</code> | 2.33.14 | 已显示，通用配置修改后可在新窗口读回。本机已确认看到功能项。 | 主进程 |
| QQ怀旧模式 <code>nostalgic</code> | 1.1.11 | 已显示。新旧导航图标节点均可替换。 | 主进程 |
| 防撤回 <code>anti_recall</code> | 0.3.0 | 已显示 | 主进程 |
| 本地查看图片和视频 <code>media_local_view</code> | 0.1.15 | 已显示 | 主进程 |
| 彻底禁用更新 <code>kill-update</code> | 0.1.6 | 无设置入口 | 主进程 |
| DeepL <code>deepl_plugin</code> | 1.2.4 | 已显示 | 主进程 |
| 演示模式 <code>DemoMode</code> | 2.2.3 | 已显示 | 主进程 |
| Telegram Theme <code>telegram_theme</code> | 4.5.3 | 已显示 | 主进程 |
| JustF5 <code>justf5</code> | 0.1.0 | 无渲染入口 | 主进程 |
| Audio Sender <code>audio_sender</code> | 1.0.4 | 无设置入口 | 主进程 |
| MomotalkNTQQ 主题 <code>momotalk_theme</code> | 4.0.1 | 已显示 | 主进程 |
| More Materials <code>more_materials</code> | 1.1.2 | 已显示 | 主进程 |
| Native Context Menu <code>native-menu</code> | 1.0.7 | 无设置入口 | 主进程 |
| 文本转语音 <code>text_to_speech</code> | 0.7.5 | 已显示，使用合成配置核对接口。 | 主进程 |
| Markdown-it <code>markdown_it</code> | 2.4.1 | 已显示 | 主进程 |
| QQCleaner <code>LLQQCleaner</code> | 1.0.1 | 已显示 | 主进程 |
| Pangu <code>LLPangu</code> | 1.0.3 | 无渲染入口 | 主进程 |
| pURLfy <code>purlfy</code> | 0.3.6 | 已显示，使用合成配置核对接口。 | 主进程 |
| NekoImageGallerySearch <code>image_search</code> | 0.2.1 | 已显示，使用合成配置核对接口。 | 主进程 |
| 自动同意好友 <code>consent</code> | 0.1.0 | 无渲染入口 | 主进程 |
| Editor Auto Script <code>editor_auto_script</code> | 0.1.0 | 无设置入口 | 主进程 |
| Link Preview <code>link_preview</code> | 0.1.3 | 已显示 | 主进程 |
| 插件检测更新API <code>LiteLoaderQQNT_CheckUpdateModule</code> | 1.7.1 | 已显示 | 主进程 |
| GPT-Reply <code>gpt_reply</code> | v2.0.1 | 已显示 | 主进程 |
| 仿星穹铁道短信UI <code>starrail_ui</code> | 0.2.1 | 已显示 | 主进程 |
| 消息聚合 <code>merge_messages</code> | 0.1.0 | 无设置入口。原版 Euphony 在场时安装与依赖顺序通过。 | 主进程 |
| 移除小尾巴 <code>plugin_remove_suffix</code> | 0.1.5 | 无设置入口 | 可重载 |
| Emoji 修复 <code>emojifix</code> | 0.2.1 | 无设置入口 | 可重载 |
| HK主题 <code>LiteLoaderQQNT-HK-Theme</code> | 1.0.6 | 无设置入口 | 主进程 |
| QQScreenshotSwitch <code>qqsss</code> | 1.0.2 | 无渲染入口 | 主进程 |
| 快捷回复 <code>QuickReply</code> | 1.1.1 | 已显示 | 主进程 |
| 快速移除会话 <code>QuicklyRemoveConversations</code> | 1.2.2 | 已显示 | 主进程 |
| CanCanNeed <code>CanCanNeed</code> | 0.3.0 | 已显示 | 主进程 |
| Kemisago <code>Kemisago</code> | 1.0.6 | 已显示 | 主进程 |
| Border Card UI Theme <code>border-card-ui-theme</code> | 1.0.7 | 已显示 | 主进程 |
| QQNoFlash <code>qqnoflash</code> | 0.1.0 | 无渲染入口 | 主进程 |
| Encrypt Chat <code>encrypt_chat</code> | 3.0.0 | 已显示。QQ 尚未提供用户标识时停用复制按钮，其余控件可用。 | 主进程 |
| 星之杖 <code>liteloader-star-wand</code> | 0.2.0 | 已显示 | 主进程 |
| Echo Message <code>echo_message</code> | 2.0.1 | 无设置入口 | 主进程 |
| 快速切换聊天窗口 <code>hotkey_change_window</code> | 1.0.1 | 无设置入口 | 可重载 |
| 修改图片概要 <code>change_summary</code> | 3.0.0 | 已显示 | 主进程 |
| QQNTnoTips <code>qqntnotips</code> | 1.1.0 | 无设置入口 | 主进程 |
| auto_format_message <code>auto_format_message</code> | 0.0.1 | 无设置入口。移除了直接返回的空函数。 | 主进程 |
| 边栏精简 <code>sidebar_simplify</code> | 0.2.0 | 已显示 | 主进程 |
| Socket.io In QQNT <code>socket_qqnt</code> | 1.0.1 | 无设置入口。窗口导出、回调及等待就绪接口返回同一客户端。 | 主进程 |
| MessageBlocker <code>message_blocker</code> | 2.1.2 | 无设置入口 | 主进程 |
| MessageSave <code>Message_Save</code> | 1.1.1 | 已显示 | 主进程 |
| 消息贴表情 <code>stick_emoji</code> | 1.0.2 | 已显示 | 主进程 |
| PGP 加密 <code>PGP_Encryption</code> | 0.2.1 | 已显示，使用合成配置核对接口。 | 主进程 |
| 移除自定义气泡 <code>Remove-Custom-Bubbles</code> | 1.1.0 | 无设置入口 | 主进程 |
| S4U 主题 <code>s4u_template</code> | 1.0.0 | 无设置入口 | 主进程 |
| lib-moremenu <code>lib_moremenu</code> | 1.0.0 | 无设置入口。移除了只打印日志的空函数。 | 主进程 |
| 侧栏编辑 <code>fuck_sidebar</code> | 0.1.2 | 已显示 | 主进程 |
| 扩大关闭按钮 <code>LARGER_close_button</code> | 0.0.1 | 无渲染入口 | 可重载 |
| LiteLoaderQQNT-ForceExit <code>lite_loader_qqnt_force_exit</code> | 1.0.0 | 已显示 | 主进程 |
| WakaTime <code>wakatime</code> | 0.1.3 | 已显示 | 主进程 |
| QQ i18n <code>liteloaderqqnt-i18n</code> | 1.0.0 | 已显示 | 主进程 |

## 其余目录项目

目录另有 23 个原项目没有完整的市场安装包。下表保留它们已有的验收结论。Euphony 和 Chronocat 的完整原版链另有[原版验收记录](original-runtime.md)。

| 项目 | 最近核对的阻碍 |
| --- | --- |
| Chii DevTools | 远程调试服务尚未限定到用户授权的调试连接。 |
| Scriptio | 已找到作者的 v4 源码，但原包向页面提供通用的主进程网络读取接口，需要限定来源和权限。 |
| 使用自定义浏览器打开链接并跳过拦截页 | 原包把链接拼入系统命令，需改为按协议校验的打开方式。 |
| Fake Message | 原包自带旧客户端；转发记录构造与发送依赖原生消息接口。 |
| OneBotApi-JS | 机器人控制服务的监听与访问授权待适配。 |
| 歪比巴卜 | 原版文本及文件加解密已通过本地回读；聊天内收发、图片与文件传输仍待验收。 |
| Euphony | 原版三个入口和消息模型已通过独立 Electron 验收，账号接口与真实收发尚待验证。 |
| LiteLoaderQQNT-Translate | 原作者仓库和发行包地址返回 404。 |
| 定时消息 | 原版需在后台按账号解析联系人并定时投递，依赖带账号授权的发送接口。 |
| PluginInstaller | 系统 URL 协议可触发另一条装包流程，需要接入用户确认和包校验。 |
| 插件列表查看 | 原版使用独立的下载和安装路径，需要接入框架安装队列。 |
| Daily Card | 已补全原版 Euphony 依赖，账号凭据和服务端抽卡资格仍影响实际抽卡流程。 |
| protocio | 已找到作者的 v4 提交，系统协议唤起其他插件的操作还需经过用户确认。 |
| 明日方舟辅助插件 | 原包内嵌旧客户端，并根据入站聊天指令控制设备；还需独立的设备授权。 |
| LittleHammer | 作者提供的插件入口为空。 |
| Chronocat | 原版宿主已进入本地媒体引擎加载流程，完整 Satori 服务和账号传输尚待验收。 |
| Chronocat Engine: Chronocat-Api | 已补全宿主依赖；联系人及消息操作仍待账号端到端验收。 |
| Chronocat Engine: Chronocat-Event | 已补全宿主依赖；真实事件接收、转换和推送仍待验收。 |
| Chronocat Engine: Media | 已通过正式版宿主与媒体引擎的转码联调；完整机器人会话仍需宿主通过账号验收。 |
| Chronocat Engine: Crychiccat | 原生闭源引擎，上游列出 Windows x64 和 Linux x64；目标 QQ 构建与架构兼容性待验证。 |
| 自动抢红包 | 涉及账户红包操作，现有框架没有相应的用户授权接口。 |
| 消息转发助手 | 原包内嵌旧客户端；自动转发需要获授权的接收事件、联系人和消息发送接口。 |
| ARK Sender | 依赖目录外的 NapCat.Framework，当前框架不提供其接口。 |

## 重载验收

70 个包中，10 个可通过窗口重载应用安装，60 个涉及主进程。消息聚合的安装前提见上文。

真实 Electron 的两个隐藏窗口共用一个临时 profile。安装测试插件并确认重载后，两个窗口的预加载都读到了新快照；停用并再次重载后，两边都变为停用，主进程始终相同。另一组双窗口运行实际框架的渲染入口，两个窗口依次显示首次安装的内容、同标识更新后的新内容，停用后两边的插件内容均消失。IPC 和浏览器回归另覆盖取消、并发期间窗口与队列变动、更新、回退、卸载、主进程依赖、待删除数据和安全模式。

逐包安装记录见 [QQ 插件市场安装覆盖](market-coverage.md)。
