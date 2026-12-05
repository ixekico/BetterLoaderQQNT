# MSpring Theme

在设置里选择强调色及背景不透明度。0 为全透明，100 为不透明。主题为强调色选择对比度更高的黑色或白色文字；改色只更新几个 CSS 变量，不重载主题文件。手写的「自定义 CSS」排在主题之后。

首次运行时，若已有旧版 `settings.json` 但还没有 `config.json`，插件会带入颜色和不透明度。旧文件保持原样；已有的新配置不会被覆盖。

包内 `theme.css` 已编译，可直接使用。修改 `theme-source/` 后，可用 Dart Sass 1.93.3 执行 `sass --style=compressed --no-source-map theme-source/style.scss theme.css`。日常运行不需要 Sass。

## 安装与版本

在 BetterLoader 设置中选择「安装本地插件」，导入 ZIP，然后正常重启 QQ。

- 上游：[MUKAPP/LiteLoaderQQNT-MSpring-Theme · 2.1.0](https://github.com/MUKAPP/LiteLoaderQQNT-MSpring-Theme/tree/aeecbc19c5de6ccabdf4f337e56c11febee7df4e)
- 本地维护版：2.1.1-beta.3；slug：`mspring-theme`；许可：MIT。
