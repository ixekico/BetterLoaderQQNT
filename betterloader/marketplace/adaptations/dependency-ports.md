# Euphony 和 Chronocat 的本地适配

这里记录独立分功能包。两组原插件的安装链、运行结果和待验功能见[原版验收](../../verification/original-runtime.md)。

| 在插件市场搜索 | 一起安装的依赖 | 支持的操作 |
| --- | --- | --- |
| 歪比巴卜 · 文本编解码 | Euphony · 本地消息模型 | 在聊天工具栏选择「文本编解码」，可直接带入选中文字，也可在设置页转换原版普通 AES 模式的 `pge:` 文本并复制结果。密钥只在本次面板内使用。 |
| Chronocat Media · WAV 转 SILK | Chronocat · 本地引擎宿主 | 选择单声道或双声道 16 位 PCM WAV，最长两分钟，转换并保存 SILK 文件。 |

每个适配包有独立的插件标识。原版加密图片、文件、聊天自动收发、网络机器人以及原生 QQ 引擎继续沿用原项目的兼容状态。原有插件配置由各自的安装保管。

## 消息模型与文本格式

渲染插件可以从 `euphony-message-model/src/index.mjs` 导入 `MessageChain`、`SingleMessage`、`PlainText` 和 `Raw`，构造消息、读取文本或转换调用方传入的消息元素。包路径取自该依赖在框架快照中的安装位置。

`eencode-text` 使用消息链构造明文。编码使用原版普通文本的 `pgd:` 内容和 `pge:` 封装，输出可由旧版 AES-CTR 读取。旧格式没有消息认证；本地适配的用途是与既有文本互通。

## 本地引擎与媒体

主进程插件从 `chronocat-local-engines/index.cjs` 获取宿主，调用 `load({name, version, apply})`。引擎在 `apply` 中使用 `ctx.chronocat.api.register(name)(method, implementation)` 注册命名方法。成功加载后可用 `api.has(method)` 查询，调用 `api[method](payload)`。

媒体引擎实现 `chronocat.internal.media.ntsilk.encode({srcPath, dstPath})`。本地主进程调用者提供普通 WAV 文件路径和新的输出路径，结果的 `duration` 沿用百分之一秒。设置页传入用户所选文件的字节；临时路径由主进程生成，编码在独立工作线程中完成。编码器及其许可证随包分发。

## 本地验收

运行 `node --test tests/market-dependency-ports.test.cjs`。测试在临时 profile 里点击真实市场按钮，检查依赖、撤销和重启扫描，再用合成文本及音频验证编解码与保存。测试结束时释放本地服务、浏览器及临时目录。

修改源码后，用 `node tools/pack-market-source.cjs 插件标识` 生成对应的待审 ZIP，再按市场 PR 流程审核。
