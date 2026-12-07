# 开发一个插件

第一个示例是「Hello BetterLoader」。它在 QQ 设置里显示一个计数按钮，用两个文件演示渲染入口和配置读写。

## 在 QQ 里试装

1. 从本站页脚下载「项目源码」，解压后打开 `examples/hello-plugin/`。
2. 打开 QQ 设置里的 BetterLoaderQQNT，选择「安装本地插件」，选中示例目录的 `manifest.json`，然后点「重载插件」。涉及主进程时按提示重启 QQ。
3. 在 QQ 设置侧栏打开「Hello BetterLoader」，点击计数按钮。关闭设置窗口再打开，次数应当保留。
4. 修改示例的 `renderer.js` 后，再次导入同一份清单并点击「重载插件」，然后打开示例设置查看改动。

## 最小清单

示例清单用 `manifest_version: 4` 声明格式，用 `injects.renderer` 指定同目录下的 `renderer.js`。标识 `hello_betterloader` 同时用于插件配置和依赖引用，发布后应保持稳定。

`renderer.js` 导出 `onSettingWindowCreated(view)`。示例在传入的容器里创建按钮，用 `LiteLoader.api.config.get` 读取已保存的次数，用 `LiteLoader.api.config.set` 写入新值。完整代码在刚才导入的示例目录中。

## 入口和生命周期

| 入口 | 格式 | 用途 |
| --- | --- | --- |
| renderer | ES module | 渲染设置页，用 DOM API 和异步配置读写 |
| preload | CommonJS | 有需要时向页面暴露一个小接口 |
| main | CommonJS | 处理窗口级能力和需要特权的本地操作 |

`onSettingWindowCreated(view)` 可能重复触发。在 view 内查找控件，不往 document 重复挂监听。主进程仍提供 `onBrowserWindowCreating` 与 `onBrowserWindowCreated`。BetterLoader 的插件接口不提供全局宿主 IPC 监听、账号登录探测和远程目录自动装包。

主进程的 `config.get/set` 是同步接口，批量异步使用 `config.setAsync`；渲染进程的 `config.get/set` 返回 Promise。单插件启停使用 `plugin.setEnabled(slug, enabled)`，全局开关使用 `plugin.setGlobalEnabled(enabled)`。旧接口 `plugin.disable(slug, undone)` 的第二个参数表示撤销禁用。API 类型位于 `types/index.d.ts`。

## 依赖与诊断

`dependencies` 填 slug 数组，不是仓库名。声明的依赖先加载；清单损坏、缺依赖、循环和入口报错会单独记入诊断。主题与普通插件之间遵循依赖顺序；不要猜目录遍历顺序。启动报告位于测试 profile 的 `.betterloader/boot.json`。

全局加载关闭时，启动报告包含 `pluginDiscoveryDeferred: true`，运行时的 `plugins` 和 `pluginOrder` 为空。设置页首次调用 `LiteLoader.api.status()` 时读取已安装清单；返回的插件状态反映本次启动，配置反映下次启动的选择。正常重启仍应用排队的安装、卸载和回退操作。

将清单、入口和资源放在同一个插件根目录。图标和入口使用相对路径；不要提交聊天数据、配置密钥或机器绝对路径。打包前检查源码中是否依赖没有随包提供的依赖库。

## 打包插件

将插件目录的内容打成 ZIP，让 `manifest.json` 位于包根，并保留入口与资源的相对路径。从「安装本地插件」导入 ZIP，变更生效后检查设置控件、保存的配置和键盘操作。

## 投稿到插件市场

Fork BetterLoader 项目仓库，在 `betterloader/marketplace/plugins/<slug>/` 放入 `plugin.zip` 和 `listing.json`。ZIP 上限为 16 MiB，清单位于包根或唯一的顶层目录中。

在 `listing.json` 中填写 `repository`（GitHub 的 owner/repo）、`revision`（40 位源码提交号）、`version` 和 `category`。分类可用 `theme`、`interface`、`chat`、`media`、`productivity` 或 `development`。向默认分支发起 PR，附上源码和发行记录。维护者在 PR 内审核，合并并完成 Pages 发布后，用户即可在 QQ 内安装。

## 本地开发循环

官网贡献者在项目根目录运行 `pnpm install --frozen-lockfile --ignore-scripts` 安装依赖，运行 `pnpm verify` 构建并检查交付物。`pnpm preview` 打开本地官网预览。插件的实际效果在 QQ 设置中按上面的步骤验证。
