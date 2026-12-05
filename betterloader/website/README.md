# BetterLoaderQQNT 官网

在 BetterLoader 包根运行：

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm preview
~~~

首页在 `dist/site/index.html`，可独立交付的 ZIP 是 `dist/site-bundle.zip`。目录页、详情、手册和下载均使用相对地址。部署到子路径或直接用浏览器打开 HTML 都可使用。发行包已存在时，`node website/build.mjs` 可单独重建官网。

## 组件来源

官网是 pnpm 工作区中的 `@betterloader/website` 包。组件来自 [Layro](https://layro.dev/components)，由 Layro CLI 以源码形式安装，文件清单、版本与摘要在 [layro-sources.json](layro-sources.json) 中。CLI 已将共享源码的导入路径解析为项目内路径。

| 界面 | 注册表组件 |
| --- | --- |
| 首页首屏 · Marketing Blocks / Heroes | [Background Paths](https://layro.dev/@kokonut-labs/background-paths) |
| 下载、安装入口、清除筛选 | [Button](https://layro.dev/@preetsuthar17/button) |
| 文档导航 | [Menubar](https://layro.dev/@educlopez/menubar) |
| 搜索 | [Halo Input](https://layro.dev/@nolly-studio/halo-input) |
| 外观选择、平台筛选 | [Select](https://layro.dev/@preetsuthar17/select) |
| 插件卡片的标题与用途说明 | [Texture Card](https://layro.dev/@nolly-studio/texture-card) |
| 插件详情字段 | [Table](https://layro.dev/@preetsuthar17/table) |

`components/` 和 `hooks/` 保存注册表源码，`ui/` 将真实产品数据传给组件。构建使用 React 预渲染 HTML、Tailwind 编译样式、esbuild 输出可在 file URL 下执行的普通脚本。下载和手册链接在关闭 JavaScript 后也能使用；启用脚本后可切换外观或筛选插件。首页的明暗预览来自真实设置页渲染器和公开插件清单，使用示例配置。

Geist 在 CSS 中本地分发，品牌图标由 Reicon 生成。Layro 上游与浏览器依赖的许可证随站保存在 `assets/`。日常构建使用已安装的依赖和本地组件源码。

目录分类和社区插件的一句话说明来自 `catalog/directory.json`。维护版取自身清单中的功能说明。更新编目后，在项目根目录运行 `node tools/catalog.mjs` 和 `node website/build.mjs` 重新生成目录页与详情页。

## 验收

~~~sh
pnpm verify
~~~

该命令包含 TypeScript 类型检查、源码与数据契约、发行包回读及 Playwright 验收。单测可用 `pnpm test` 运行。对已有构建执行 `node website/check-browser.mjs` 可单独验证官网，首个参数或 `BL_SITE_DIR` 可指定其他站点目录。

浏览器验收覆盖键盘、Esc 与焦点归还、实际 ZIP 的 SHA-256、触屏筛选、刷新及返回、旧书签、减少动态、离线和无脚本浏览。另核对 Paper 与 Black 的渲染颜色、首次绘制、系统切换、跨页与多标签页同步、存储受限时的操作。桌面和手机截图保存在 `dist/website-qa/`。Windows 默认使用 Edge，其他系统使用 Playwright Chromium；`BROWSER_CHANNEL` 可指定已安装的浏览器通道。
