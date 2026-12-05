# Euphony 和 Chronocat 原版验收

2026-12-03，Windows x64。12 个原版插件均通过独立安装、应用待办和重新扫描。两组的 QQ 账号端到端功能仍待验收。正式市场保留原版待适配状态。[逐包安装队列与运行记录](original-runtime.json)

## 原包与依赖

每个项目使用全新的临时 profile，通过市场客户端的安装入口提交一次请求。验收用的只读传输提供校验过的原始 ZIP，使用实际安装器处理依赖、校验清单和应用待办。未向运行中的 QQ 发布测试索引。

| 选中的原插件 | 包内版本 | 同一笔操作加入的依赖 | 重新扫描 |
| --- | --- | --- | --- |
| Euphony | 1.1.1 | — | 通过 |
| Fake Message | 1.0.2 | Euphony | 通过 |
| 歪比巴卜 | 2.1.4 | Euphony | 通过 |
| 定时消息 | 1.7.0 | Euphony、插件检测更新 API | 通过 |
| Daily Card | 1.0.3 | Euphony | 通过 |
| 明日方舟辅助插件 | 1.0.1 | Euphony | 通过 |
| 消息转发助手 | 0.3.1 | Euphony | 通过 |
| Chronocat | 0.2.19 | — | 通过 |
| Chronocat API 引擎 | 0.2.19 | Chronocat | 通过 |
| Chronocat Event 引擎 | 0.2.19 | Chronocat | 通过 |
| Chronocat Media 引擎 | 0.2.19 | Chronocat | 通过 |
| Chronocat Crychiccat 引擎 | 0.2.19 | Chronocat | 通过 |

四个 Chronocat 引擎的原始清单都写了空依赖。Daily Card 自带 Euphony 客户端模块，其预加载入口仍依赖独立 Euphony 插件提供的桥。这五项现在按已核对的清单字节补全宿主依赖。两套原宿主同时移出测试清单后，10 个下游均报告缺少依赖；宿主存在时都排在相应下游之前。原版 ZIP、磁盘清单和入口文件保持原样。

Euphony 的发布标签为 1.1.2，正式 ZIP 内的版本号为 1.1.1。Chronocat 检查了 v0.2.19 的五个正式发行 ZIP。Media 的引擎脚本与目录仓库源码归档的同名文件长度相等、内容不同，功能测试采用正式发行物。[Euphony 发布记录](https://github.com/xtaw/LiteLoaderQQNT-Euphony/releases/tag/1.1.2) · [Chronocat 发布记录](https://github.com/chrononeko/chronocat/releases/tag/v0.2.19)

还对照了 Euphony 正式包中 21 个 SDK JavaScript 文件，比较时统一换行。消息转发助手内嵌的 21 个文件全部一致，歪比巴卜和明日方舟辅助插件各有 2 个不同。Fake Message 带有其中 17 个，3 个不同；Daily Card 带有其中 8 个，4 个不同。更新共享宿主时，这些内嵌文件仍由各下游包提供。

## 执行原版代码的结果

| 验收对象 | 环境与结果 |
| --- | --- |
| Euphony | 独立的官方 Electron 37.1.0 / Node 22.16.0，渲染沙箱和上下文隔离开启。加载原版 main、preload 和 renderer，执行窗口创建回调。原版公开 SDK 导出 20 项，用原版消息链读入、追加并转换了两段合成文本。 |
| 歪比巴卜 | 原版 AES 模块完成普通文本和 4,097 字节合成文件的加密、解密。文件回读与输入逐字节相等。 |
| Chronocat 宿主与 Media | 同一个独立 Electron 主进程加载两个正式包的入口。测试消费者通过原版宿主的引擎注册表请求转码，实际运行了正式包自带的媒体程序。宿主另有一次 conhost 启动请求被隔离环境阻止。该测试未连接账号。 |
| Chronocat Media 转码 | 1 秒、24 kHz、440 Hz 的合成 WAV 经原宿主和原引擎产生 3,326 字节 SILK，接口返回 100 厘秒。输出与单独调用原引擎的结果逐字节一致。独立解码器回读 1,040 毫秒，检测到 438 次正向过零。 |

## 完整功能仍缺的证据

Euphony 下游还依赖实际账号的联系人、入站事件、消息投递或账号服务。换用正确的加载顺序解决了装包依赖，以上验收未覆盖真实收发、抽卡或远程设备操作。

Chronocat 的完整服务还需在受支持的机器人环境中验证授权、API 请求和事件推送。Crychiccat 是闭源原生引擎；上游维护者曾确认其与一个较早的 Windows QQ 构建存在兼容问题。本次没有能证明它可用于 QQ 9.9.23-42086 的原生功能结果。[上游引擎说明](https://chronocat.vercel.app/guide/install/engine/crychiccat) · [维护者的兼容性记录](https://github.com/chrononeko/bugtracker/issues/83)

分功能候选包的验收另行保留。原插件的完整功能验收数只依据原版自身的端到端结果。
