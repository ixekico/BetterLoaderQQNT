# 离线二维码识别

按住 Alt（macOS 为 Option）右击一张图片，或到插件设置里用文件选择器打开本地图片。结果只作为文本显示，按「复制」才会写入剪贴板。Esc 可关闭结果。

文件选择器支持 PNG、JPEG、WebP、GIF 与 BMP，最大 12 MiB。普通右键保留宿主行为；跨域图片不能读取像素时，请选择本地原图。计算前按比例缩至最长边 2048 像素，一次只处理一张。

解码器基于 [jsQR 1.4.0](https://github.com/cozmo/jsQR)，仅在首次识别时加载。`vendor/jsQR.mjs` 保留 npm 模块内部代码，把 UMD 全局导出替换为 ES 模块默认导出，换行统一为 LF；许可位于 `vendor/jsQR-LICENSE`。输入文件 `jsqr@1.4.0/dist/jsQR.js` SHA-256：`bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859`。

## 安装与版本

在 BetterLoader 设置中选择「安装本地插件」，导入 ZIP，然后正常重启 QQ。

- 上游：[xh321/LiteLoaderQQNT-QR-Decode · 1.3.12](https://github.com/xh321/LiteLoaderQQNT-QR-Decode/tree/42f778e528f8270665d178783b66da8197b3761d)
- 本地维护版：1.4.0-beta.3；slug：`qr_code`；许可：MIT（解码库 Apache-2.0）。
