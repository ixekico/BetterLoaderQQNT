# BetterLoader 的模块与契约

仓库根的 `.github/` 管理 CI。`betterloader/` 是 Node 包根。发布核心、六个独立维护的插件以及静态官网都由该包构建。上游发行版、早期恢复的 Git 树和现行派生版的关系见包 README。下列路径均相对包根。

## 依赖方向

```mermaid
flowchart TD
    Host[QQNT / Electron] --> Main[src/main.js]
    Main --> API[main/api 与 main/store]
    Main --> Plan[发现与依赖规划]
    API --> Core[core 配置、事务、路径、资源]
    API --> Trust[adapters/qqnt]
    Main --> Hooks[宿主窗口与进程生命周期]
    Pre[preload/api] -->|快照与受控操作| API
    Renderer[renderer 设置与插件 SDK] -->|LiteLoader.api| Pre
    Hooks --> Runtime[common/runtime]
    Preload[preload 插件运行时] --> Runtime
    Renderer --> Runtime
    Catalog[目录快照、锁与维护插件清单] --> Index[tools/catalog]
    Index --> Web[website/build]
    Index --> API
    Release[tools/release 与 bundle] --> Web
    Web --> Site[dist/site]
```

| 概念 | 状态所有者或输入 | 读取者与边界 |
| --- | --- | --- |
| 插件元数据 | 插件目录里的 v4 manifest，发现时接受早期单数 author | 安装、扫描、目录、发行共用校验。文件原始字节用于摘要。 |
| 已安装与可加载 | 启用加载时由启动扫描和依赖规划产生 plugins 与 pluginOrder；全局关闭时由第一次 status 请求生成管理清单 | main 保存实际运行结果，preload 与 renderer 只消费启动快照。关闭加载后的管理清单按启动时策略标记禁用，配置记录下一次启动的意图。 |
| 配置和启停意图 | ConfigStore 的文件、按 slug 的缓存和异步队列，框架默认值在 common/static/config.json | main/store 处理全局与单插件启停。设置页通过 IPC 读取用户意图和本次启动实际状态。 |
| 安装、删除、回退 | PluginInstaller 的操作日志、暂存目录和备份 | 应用待处理事务后再扫描。重启恢复测试覆盖目录交换中断。 |
| 生命周期 | 每个进程的 EventRuntime 实例拥有注册表、清理函数和重放参数 | 各进程适配自己的宿主事件，共享派发和错误隔离语义。 |
| 身份与授权 | qqnt 适配器登记的 webContents、主帧与来源 | main/api 维护可调用方法、参数及确认框。local 资源策略另由 core/resource 实施。 |
| 诊断 | main 中的有界错误列表、插件阶段错误及 boot.json | 状态 API 返回副本，设置页展示最近错误。启动报告也覆盖启动失败。 |
| 插件交互 | renderer/plugin-ui 的设置表单和反馈，插件自己定义字段与偏好 | 每个维护插件可单独分发。保留 v4 自定义元素和 SDK 资源地址。 |
| 官网 | catalog/sources、pack-locks、compatibility-notes 与本地插件生成 index.json | 网站读取目录与校验过的下载索引。website/pages 生成静态页面，website/ui 组合 Layro 组件并绑定浏览器交互，构建清单管理增量输出。 |
| 设计探索 | prototypes 中的可独立预览方案和历史快照 | 正式构建入口是 website/build；历史基准由其各自的验证脚本读取。 |

## 运行边界

主进程和预加载使用 CommonJS，官网构建与 renderer 使用 ESM。浏览器侧不打包 Node 依赖。外部插件拥有宿主运行权限；信任判定在主进程的请求入口。账号、登录与云端存储由宿主管理。运行时目录受 LITELOADERQQNT_PROFILE 控制，BETTERLOADER_SAFE_MODE=1 跳过插件及待处理操作。QA 的浏览器通道和构建目录覆盖只影响验证工具。

包中唯一直接生产依赖是 yauzl。fflate 用于构建与测试，Playwright 验证离线界面，Python 标准库制作社区包。目录刷新工具单独联网，日常构建读取本地快照。独立发布的 Python 配方需要能在没有 Node 的机器上运行。

## 决策

- 保留仓库中的真实包目录。CI 在包根验证，工程记录放在仓库根的 engineering，避免被 docs 的站点生成器和核心发行包自动发布。
- 区分本次启动的状态与下次启动的配置意图，两者的差异供设置页显示“待重启”。
- 保留 v4 同步启动快照、同步主进程配置、异步界面 API 和旧版 disable 的 undone 参数，各有调用方和时序契约。

## 文件级依赖图

在包根运行 `node tools/architecture.mjs --dot` 可得到当前文件级有向图，包含框架、维护插件、示例、官网和开发工具。直接运行 `node tools/architecture.mjs` 会列出违规文件、行号或循环路径。常规测试与 CI 都执行同一分析器。

core 可使用 Node 文件系统和锁定的运行时库，common 供多个进程共用；main 组合 adapters、core 与 common，preload 和 renderer 依赖 common。维护插件之间独立，通过公开的 renderer/plugin-ui.js 使用设置 SDK。工具可消费 core，生产代码不得反向依赖工具、原型或测试。

动态插件入口、宿主主程序和沙箱预加载器按运行时路径解析，见主进程、预加载与 renderer 三处入口。它们由启动、IPC、插件及重启夹具覆盖。图片、样式、动态 DOM 与第三方包内部依赖属于资源或供应链边界，DOT 输出描述项目内的 JavaScript 模块引用。

## 修改入口与决策依据

| 业务变更 | 权威实现与契约 | 验证入口 |
| --- | --- | --- |
| v4 平台、类型、阶段与字段 | manifest.schema.json 提供枚举；core/manifest 负责单数作者、路径与在盘入口，core/plugins 按图给出顺序、原因和状态。历史 probe 使用 resolvePlugins。 | core-registry、core、目录索引重建 |
| 安装包内容和事务恢复 | core/plugin-package 的 unpackPlugin 返回已核验的暂存内容。core/installer 维护 operations.json、备份和恢复位置。发布方调用同一份入口收据规则。 | core-install、community-pack、integration |
| 配置缓存、启停与并发 | core/config 拥有每个 slug 的缓存和写队列；main/store 创建 profile 实例，保存启停意图。框架设置页调用 setEnabled 或 setGlobalEnabled。 | profile、IPC、双窗口浏览器测试 |
| 创建宿主环境及注册插件 | main.js 组合本次启动，main/api 注入进程环境、返回快照并登记允许的操作；adapters/qqnt 校验宿主。preload/api 提供异步调用，preload/module 管理隔离环境的文件缓存。 | core-registry、IPC、integration |
| 资源与错误处理 | core/paths 检查目录约束，core/resource 决定可读资源，core/open 控制打开目标。main/api 记录最近 100 个诊断和每个插件最近 5 个窗口错误；core/boot 持久化启动摘要。配置写队列在单次失败后仍能接受后续写入；事务的下次启动恢复由日志驱动。 | core、boot、core-install、IPC |
| 插件 UI 与官网 | renderer/components 提供宿主自定义元素，renderer/plugin-ui 提供维护插件的设置表单。website/ui 组合 Layro 组件，website/pages 预渲染页面，website/markdown 转换手册。官网设计与交互约定见 website/DESIGN.md。 | plugins-browser、site、website/check-browser |
| 构建与资产 | tools/verify 调用目录生成、发行、官网构建与最终归档。tools/archive 回读成品并生成摘要。打包输入的字节由 .gitattributes 约定。 | archive、preview、CI 换行比对、独立检出比对 |

| 决策 | 考虑过的方案 | 采用依据 |
| --- | --- | --- |
| 清单枚举 | 引入完整 schema 运行时；构建时生成校验代码；直接读取随包 schema 中的枚举 | 现有校验还能检查磁盘入口和规范化历史作者。读取枚举保留已有错误信息，核心包沿用原生产依赖。 |
| 状态所有权 | 给可重置单例增加初始化检查；每个 profile 创建独立实例 | 文件路径、缓存、事务和错误接收方具有相同生命周期。双实例可直接验证隔离。 |
| IPC 契约 | 从服务方法自动暴露桥；在两个进程显式注册角色接口并用真实桥测试 | preload 是宿主启动时加载的独立脚本。主进程有额外权限与确认语义，桥的传输和公开行为可单独验证。 |
| 打包 | 各入口保留 ZIP 流程；共享可回读的归档写入器 | 发行、源码和站点共用压缩参数及内容核验。脚本权限和公开索引的字段由各交付物决定。 |
| 窗口更新 | 让界面先刷新整份配置再保存；让配置所有者更新一个字段 | 两次 IPC 之间仍可能出现另一个窗口的写入。主进程在一次操作里读取最新配置并写入目标字段。 |
| 静态依赖分析 | 文本匹配；解析 JavaScript AST；仅在运行时观察导入 | AST 可分辨真实引用与注释、测试字符串，并能覆盖未执行的分支。Acorn 仅作开发依赖。 |
