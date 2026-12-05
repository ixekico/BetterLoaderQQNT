# 自定义 CSS

在插件设置粘贴样式，按「保存设置」。清空并保存即可还原。当前设置窗口立即生效，其他窗口下次打开时使用新设置。

```css
.sidebar-nav .nav-item {
    font-size: 16px;
    padding-block: 4px;
}
@media (prefers-color-scheme: dark) {
    .sidebar-nav { color: #ddd; }
}
```

离线子集支持普通选择器、`@media`、颜色、字号、尺寸、间距、边框与有限的数字/色值主题变量。不能用它载入图片、字体、导入样式或嵌套选择器。按浏览器 CSS 解析结果检查属性；单次最多 256 KiB。非法旧配置不会阻止打开设置页。上游 `style.css` 不会被读取；请把需要的规则手动粘入，原文件可保留。

## 安装与版本

在 BetterLoader 设置中选择「安装本地插件」，导入 ZIP，然后正常重启 QQ。

- 上游：[xh321/LiteLoaderQQNT-Custom-CSS · 0.1.1](https://github.com/xh321/LiteLoaderQQNT-Custom-CSS/tree/ed72ceafcac23ed6697d09611542bcaf8a7e5f72)
- 本地维护版：0.2.0-beta.3；slug：`custom_css`；许可：MIT。
