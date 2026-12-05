"""Install BetterLoader in QQ, or migrate an existing external loader."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import uuid


KIT = Path(__file__).resolve().parents[1]
PIN = "@INVENTORY_SHA256@"
STORE = ".betterloader-setup"
BOOT = "framework/src/main/external.cjs"
HOST_PACKAGE = {
    "name": "betterloader-qqnt-host", "version": "1.0.0", "private": True,
    "description": "BetterLoaderQQNT 外部加载入口", "main": "./src/main.js",
    "qwqnt": {"inject": {"main": "./src/main.js"}},
}
LINK_PATTERN = re.compile(r"\.\./\.betterloader-setup/releases/([0-9a-f]{32})/framework/src/main/external\.cjs")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def plain(path):
    if path.is_symlink():
        raise ValueError(f"路径已被链接替换：{path}")
    return path


def read_file(path):
    if not plain(path).is_file():
        raise ValueError(f"需要普通文件：{path}")
    return path.read_bytes()


def read_json(path):
    value = json.loads(read_file(path))
    if not isinstance(value, dict):
        raise ValueError(f"需要 JSON 对象：{path}")
    return value


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def atomic_write(path, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fchmod(f.fileno(), mode)
            os.fsync(f.fileno())
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def select_release(entry, release_id):
    temp = entry.with_name(".entry-" + uuid.uuid4().hex)
    temp.symlink_to(f"../{STORE}/releases/{release_id}/{BOOT}")
    try:
        os.replace(temp, entry)
    finally:
        temp.unlink(missing_ok=True)


def read_inventory(folder, pin):
    raw = read_file(folder / "setup-files.json")
    if digest(raw) != pin:
        raise ValueError("发行清单校验失败，请使用完整的发行 ZIP。")
    inventory = json.loads(raw)
    if inventory["format"] != 1 or not {"package.json", "src/main.js", "src/main/external.cjs"} <= inventory["files"].keys():
        raise ValueError("核心包缺少外部加载入口。")
    for name, checksum in inventory["files"].items():
        if not all(re.fullmatch(r"[A-Za-z0-9@_-][A-Za-z0-9@._-]*", part) for part in name.split("/")) or not re.fullmatch(r"[a-f0-9]{64}", checksum):
            raise ValueError(f"发行清单条目无效：{name}")
    return inventory, raw


def verify_files(folder, inventory, destination=None):
    for name, checksum in inventory["files"].items():
        path = folder / name
        if path.resolve(strict=True) != path or not path.is_file():
            raise ValueError(f"发行文件类型异常：{name}")
        data = path.read_bytes()
        if digest(data) != checksum:
            raise ValueError(f"框架文件校验失败：{name}")
        if destination is not None:
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)


def inspect_release(store, release_id):
    if not re.fullmatch(r"[a-f0-9]{32}", release_id):
        raise ValueError("版本记录无效。")
    folder = plain(store / "releases" / release_id)
    state = read_json(folder / "install.json")
    if state["format"] != 1 or not re.fullmatch(r"[a-f0-9]{64}", state["inventory"]):
        raise ValueError("安装记录无效。")
    for key, size in (("previous", 32), ("original", 64)):
        if state[key] is not None and not re.fullmatch("[a-f0-9]{%d}" % size, state[key]):
            raise ValueError("备份记录无效。")
    if state["profile"] is not None and not Path(state["profile"]).is_absolute():
        raise ValueError("插件数据目录必须是绝对路径。")
    return folder, state


def verify_release(folder, state):
    runtime = plain(folder / "framework")
    inventory, _ = read_inventory(runtime, state["inventory"])
    for path in runtime.rglob("*"):
        name = path.relative_to(runtime).as_posix()
        if path.is_symlink() or (not path.is_dir() and name != "setup-files.json" and name not in inventory["files"]):
            raise ValueError(f"版本目录含清单以外的文件：{name}")
    verify_files(runtime, inventory)
    return inventory["version"]


def stage_release(releases, record, inventory, raw):
    release_id = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=releases) as scratch:
        prepared = Path(scratch) / "release"
        runtime = prepared / "framework"
        runtime.mkdir(parents=True)
        verify_files(KIT, inventory, runtime)
        (runtime / "setup-files.json").write_bytes(raw)
        (prepared / "install.json").write_bytes(json_bytes(record))
        verify_release(prepared, record)
        prepared.rename(releases / release_id)
    return release_id


def external_package(pkg):
    name = pkg.get("name")
    distributed_loader = name == "betterloader-qqnt" and "scripts" not in pkg and "devDependencies" not in pkg
    return (name == "liteloader-qqnt" or distributed_loader) and pkg.get("main") in ("./src/main.js", "src/main.js")


def is_loader_directory(folder):
    if not (folder / "package.json").is_file():
        return False
    try:
        return external_package(read_json(folder / "package.json"))
    except (ValueError, OSError):
        return False


def loader_candidates(system, home):
    if system == "darwin":
        bases = [home / "Library/Containers/com.tencent.qq/Data/Documents", home / "Library/Application Support"]
    else:
        bases = [Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share"), home / ".local/share",
                 Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config"), home / ".config"]
    paths = [base / name for base in bases if base.is_absolute() for name in ("LiteLoaderQQNT", "BetterLoaderQQNT")]
    if os.environ.get("LITELOADERQQNT_PROFILE"):
        paths.append(Path(os.environ["LITELOADERQQNT_PROFILE"]).expanduser())
    paths.append(home / "Documents/LiteLoaderQQNT")
    return list(dict.fromkeys(p.resolve() for p in paths if is_loader_directory(p)))


def choose_target(args):
    if args.loader_dir:
        return args.loader_dir.expanduser().resolve(), False
    if args.qwqnt_plugins:
        parent = args.qwqnt_plugins.expanduser().resolve(strict=True)
        legacy = list(dict.fromkeys(p.resolve() for p in parent.iterdir() if is_loader_directory(p)))
        if any(p.parent != parent for p in legacy):
            raise ValueError("宿主中的加载器指向外部目录，请用 --loader-dir 指定该目录。")
        target = plain(parent / "betterloader-qqnt")
        if len(legacy) > 1 or (legacy and legacy[0] != target and (target / "package.json").exists()):
            raise ValueError("检测到多套加载器，请用 --loader-dir 指定要管理的一套。")
        return (legacy[0], False) if legacy else (target, True)
    found = loader_candidates(sys.platform, Path.home())
    if len(found) == 1:
        return found[0], False
    if found:
        raise ValueError("找到多个 LiteLoader，请用 --loader-dir 指定：" + "、".join(map(str, found)))
    if sys.stdin.isatty() and args.action == "install":
        mode = input("选择宿主：1 外置 LiteLoader，2 QwQNT：").strip()
        if mode in ("1", "2"):
            value = input("LiteLoader 框架目录：" if mode == "1" else "QwQNT 的 plugins 目录：").strip()
            if value:
                if mode == "1":
                    args.loader_dir = Path(value)
                else:
                    args.qwqnt_plugins = Path(value)
                return choose_target(args)
    raise ValueError("请选择已接入 QQ 的外置 LiteLoader（--loader-dir 路径），或 QwQNT 的插件目录（--qwqnt-plugins 路径）。")


def run(args):
    import fcntl
    root, new_host = choose_target(args)
    if root == KIT or KIT in root.parents or root in (Path.home().resolve(), Path("/")):
        raise ValueError("请将解压目录和加载器目录分开放置。")
    if any(p.suffix.lower() == ".app" or (p.name.lower() == "resources" and (p / "app/package.json").is_file())
           for p in (root, *root.parents)):
        raise ValueError("请选择用户目录中的外置加载器。")
    if new_host and args.action == "install":
        root.mkdir(exist_ok=True)
    if not root.is_dir() or root.stat().st_uid != os.geteuid():
        raise ValueError("请选择当前用户的加载器目录。")
    # Lock the directory inode: a crash releases the lock without leaving a lockfile.
    lock = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        manage(root, new_host, args)
    finally:
        os.close(lock)


def manage(root, new_host, args):
    store = plain(root / STORE)
    releases = plain(store / "releases")
    backups = plain(store / "backups")
    package = plain(root / "package.json")
    src = plain(root / "src")
    entry = src / "main.js"
    pkg = read_json(package) if package.exists() else {}
    legacy = external_package(pkg)
    if not legacy and pkg != HOST_PACKAGE:
        allowed = {STORE, "src"}
        if releases.is_dir():
            allowed.update(("plugins", "data", ".betterloader"))
        foreign_files = any(p.name not in allowed for p in root.iterdir())
        if not new_host or package.exists() or foreign_files or (src.exists() and any(p != entry for p in src.iterdir())):
            raise ValueError("目标目录不是可接入的 LiteLoader 或空的 QwQNT 插件目录。")
    current = None
    state = None
    if entry.is_symlink():
        match = LINK_PATTERN.fullmatch(os.readlink(entry))
        if not match:
            raise ValueError("外部入口已经改变，请核对加载器目录。")
        current = match.group(1)
        folder, state = inspect_release(store, current)
    elif legacy and not entry.is_file():
        raise ValueError("LiteLoader 入口 src/main.js 不存在。")
    elif not legacy and entry.exists():
        raise ValueError("已有其他入口文件，请核对插件目录。")

    if args.action == "check":
        if not current:
            raise ValueError("此目录尚未启用 BetterLoader。")
        version = verify_release(folder, state)
        if not package.is_file():
            raise ValueError("缺少宿主插件的 package.json，请重新安装。")
        print(f"BetterLoader {version} · {root}")
        return
    if args.action in ("rollback", "uninstall"):
        if not current:
            print("该目录未启用 BetterLoader。")
            return
        if args.action == "rollback" and state["previous"]:
            previous = state["previous"]
            version = verify_release(*inspect_release(store, previous))
            select_release(entry, previous)
            print(f"已回退到 BetterLoader {version}。请正常重启 QQ。")
        elif state["original"]:
            original = plain(backups / state["original"])
            data = read_file(original)
            if digest(data) != state["original"]:
                raise ValueError("LiteLoader 入口备份校验失败。")
            atomic_write(entry, data, stat.S_IMODE(original.stat().st_mode) & 0o777)
            print("已恢复原加载器入口。请正常重启 QQ。")
        elif args.action == "rollback":
            raise ValueError("首次安装没有上一版本。可使用 uninstall 取消注册。")
        else:
            if package.exists() and pkg != HOST_PACKAGE:
                raise ValueError("宿主包已更改，保留当前入口。")
            package.unlink(missing_ok=True)
            entry.unlink()
            print("已取消 BetterLoader 注册，插件和配置保留在数据目录。")
        return

    inventory, raw = read_inventory(KIT, PIN)
    original_hash = state["original"] if state else None
    previous = current
    profile = state["profile"] if state else None
    if args.profile:
        profile = str(args.profile.expanduser().resolve())
    elif not state and os.environ.get("LITELOADERQQNT_PROFILE"):
        profile = str(Path(os.environ["LITELOADERQQNT_PROFILE"]).expanduser().resolve())
    elif not state and legacy and sys.platform == "linux" and not (root / "plugins").exists():
        old_profile = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "LiteLoaderQQNT"
        if old_profile.is_absolute() and (old_profile / "plugins").is_dir():
            profile = str(old_profile.resolve())
    if profile:
        data_dir = Path(profile)
        if store == data_dir or store in data_dir.parents or KIT == data_dir or KIT in data_dir.parents:
            raise ValueError("插件数据请选择独立目录，或沿用原插件所在目录。")
        if data_dir.exists() and not data_dir.is_dir():
            raise ValueError(f"插件数据路径不是文件夹：{data_dir}")
    if current:
        try:
            active_version = verify_release(folder, state)
        except (OSError, ValueError) as error:
            print(f"现有框架需修复：{error}", file=sys.stderr)
            previous = state["previous"]
        else:
            if state["inventory"] == PIN and state["profile"] == profile:
                if not package.exists() and new_host:
                    atomic_write(package, json_bytes(HOST_PACKAGE), 0o644)
                print(f"已安装 BetterLoader {active_version} · {root}")
                return
    for directory in (src, store, releases, backups):
        directory.mkdir(exist_ok=True)
    if not current and legacy:
        data = entry.read_bytes()
        original_hash = digest(data)
        backup = plain(backups / original_hash)
        if backup.exists():
            if digest(read_file(backup)) != original_hash:
                raise ValueError("原入口备份校验失败。")
        else:
            atomic_write(backup, data, stat.S_IMODE(entry.stat().st_mode) & 0o777)
    record = {"format": 1, "inventory": PIN, "previous": previous, "original": original_hash, "profile": profile}
    release_id = stage_release(releases, record, inventory, raw)
    if not current and legacy and digest(entry.read_bytes()) != original_hash:
        raise ValueError("LiteLoader 入口在安装期间已变化。")
    select_release(entry, release_id)
    if not package.exists():
        atomic_write(package, json_bytes(HOST_PACKAGE), 0o644)
    print(f"已安装 BetterLoader {inventory['version']} · {root}\n正常重启 QQ，在设置侧栏打开 BetterLoaderQQNT。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="安装或管理 Linux 和 macOS 的 BetterLoader。")
    parser.add_argument("action", nargs="?", default="install", choices=["install", "check", "rollback", "uninstall"])
    location = parser.add_mutually_exclusive_group()
    location.add_argument("--qq-path", type=Path, help="QQ 安装目录，macOS 可指定 QQ.app")
    location.add_argument("--loader-dir", type=Path, help="已接入 QQ 的外置 LiteLoader 或 BetterLoader 目录")
    location.add_argument("--qwqnt-plugins", type=Path, help="QwQNT 宿主的 plugins 目录")
    parser.add_argument("--profile", type=Path, help="存放 plugins 和 data 的目录")
    parser.add_argument("--destination", type=Path, help="保存框架及回退版本的用户目录")
    options = parser.parse_args()
    if sys.platform not in ("linux", "darwin"):
        parser.exit(1, "该入口适用于 Linux 和 macOS。Windows 请使用 Install.cmd。\n")
    os.umask(0o077)
    try:
        if os.geteuid() == 0 and not os.environ.get("SUDO_UID"):
            raise ValueError("请从普通用户终端运行安装脚本，需要时会请求管理员权限。")
        if os.geteuid() == 0 and os.environ.get("SUDO_UID"):
            import pwd
            account = pwd.getpwuid(int(os.environ["SUDO_UID"]))
            if account.pw_uid == 0:
                raise ValueError("请从普通用户终端运行安装脚本。")
            os.environ["HOME"] = account.pw_dir
            os.setegid(account.pw_gid)
            os.seteuid(account.pw_uid)
        if options.loader_dir or options.qwqnt_plugins:
            run(options)
        else:
            # Load the companion from this verified offline kit, including in -I mode.
            inventory, _ = read_inventory(KIT, PIN)
            helper = KIT / "tools/native_posix.py"
            if digest(read_file(helper)) != inventory["files"]["tools/native_posix.py"]:
                raise ValueError("安装器文件校验失败，请完整解压新版 ZIP。")
            sys.path.insert(0, str(helper.parent))
            sys.modules["install_posix"] = sys.modules[__name__]
            from native_posix import run_native
            run_native(options)
    except (EOFError, KeyboardInterrupt):
        parser.exit(1, "已取消。\n")
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"BetterLoader：{error}\n")
