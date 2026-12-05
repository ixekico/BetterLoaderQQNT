# 安装指南

从首页下载 BetterLoader ZIP，完整解压，然后正常退出 QQ。三种系统都可以直接从原版 QQ 安装。

## Windows

双击 `Install.cmd`，按回车选择安装。根据提示选择包含 `QQ.exe` 的文件夹。

## Linux

在解压目录打开终端，运行：

~~~sh
sh ./Install.sh
~~~

脚本会查找 `/opt/QQ`，把框架和插件数据放到用户目录。写入 QQ 安装目录时，按终端提示输入管理员密码。

自定义位置可以直接指定：

~~~sh
sh ./Install.sh --qq-path "/QQ/安装目录"
~~~

## macOS

在 Finder 中打开解压目录，双击 `Install.command`。也可以在终端运行 `sh ./Install.sh`。

脚本会查找 `/Applications/QQ.app`，核对应用身份，保存原入口和签名文件，再为改动后的应用生成本地签名。系统级安装的恢复备份由管理员保管。旧版本如果只有个人目录中的备份，需先用腾讯官方安装包恢复 QQ，再安装新版。自定义位置使用：

~~~sh
sh ./Install.sh --qq-path "/Applications/QQ.app"
~~~

安装完成后，从平常的快捷方式正常启动 QQ，在设置侧栏打开 BetterLoaderQQNT。[安装第一个插件](user.md#安装一个维护插件)

## 沿用插件和配置

插件存放在 `plugins`，配置存放在同级的 `data`。Windows 安装菜单中的插件路径选择这两个目录的上级。Linux 和 macOS 会自动寻找原 LiteLoader 插件目录；有多份目录时，用 `--profile` 指定要沿用的一份：

~~~sh
sh ./Install.sh --profile "/原来的插件数据目录"
~~~

已经设置的 `LITELOADERQQNT_PROFILE` 优先生效。升级和回退会沿用当前数据目录。

## 更新、检查与回退

更新时退出 QQ，解压新版并再次运行安装脚本。Windows 使用 `Install.cmd` 菜单，Linux 和 macOS 使用下列命令。自定义安装目录时，加上同样的 `--qq-path` 参数。

| 操作 | Linux、macOS |
| --- | --- |
| 检查当前安装 | `sh ./Install.sh check` |
| 回退到上个版本 | `sh ./Install.sh rollback` |
| 卸载框架 | `sh ./Install.sh uninstall` |

`check` 在当前安装通过检查时返回 0；未安装、目标不符或校验失败时返回非零。

卸载会恢复原来的 QQ 入口；macOS 同时恢复安装前保存的签名文件。插件和配置保存在用户目录。QQ 更新后，对当前版本重新运行脚本即可。[插件管理](user.md#管理已安装的插件)

## 其他接入方式

已有外置 LiteLoader 时，仍可用 `--loader-dir "/外置框架目录"` 原位迁移。使用 QwQNT 时可用 `--qwqnt-plugins "/qwqnt-storage/plugins"` 注册 BetterLoader。首次直接安装使用上面的默认命令即可。
