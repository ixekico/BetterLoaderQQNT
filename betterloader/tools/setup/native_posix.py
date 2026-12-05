"""Native QQ installation, with the QQ package manifest as the version switch."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import plistlib
import re
import stat
import subprocess
import sys

import install_posix as setup


ENTRY = re.compile(r"^\./\.betterloader/([a-f0-9]{32})\.cjs$")
ORIGINAL_MAIN = "./application.asar/app_launcher/index.js"
SYSTEM_RECOVERY_ROOT = Path("/private/var/db/BetterLoaderQQNT-recovery")
TENCENT_PUBLISHERS = {"tencent", "tencent technology (shanghai) company limited",
                     "tencent technology (shenzhen) company limited"}


def resources_at(target):
    target = target.expanduser().resolve(strict=True)
    candidates = [target / "Contents/Resources", target / "resources", target]
    config = target / "versions/config.json"
    if config.is_file():
        version = setup.read_json(config).get("curVersion", "")
        if not isinstance(version, str) or version in (".", "..") or not re.fullmatch(r"[a-zA-Z0-9._-]+", version):
            raise ValueError("QQ 版本配置无效。")
        candidates.insert(0, target / "versions" / version / "resources")
    for folder in candidates:
        if (folder / "app/package.json").is_file() and (folder / "app/application.asar").is_file():
            if folder.resolve() != folder or (folder / "app").is_symlink():
                raise ValueError("QQ 资源目录中有指向其他位置的链接。")
            return folder
    raise ValueError(f"找不到 QQ 的 resources/app：{target}")


def locate(args, system):
    if args.qq_path:
        return resources_at(args.qq_path)
    if system == "darwin":
        candidates = [Path.home() / "Applications/QQ.app", Path("/Applications/QQ.app")]
    else:
        candidates = [Path("/opt/QQ"), Path("/opt/qq"), Path("/usr/lib/qq")]
    found = []
    for candidate in candidates:
        if candidate.is_dir():
            found.append(resources_at(candidate))
    found = list(dict.fromkeys(found))
    if len(found) == 1:
        return found[0]
    if not found and setup.loader_candidates(system, Path.home()):
        return None
    if sys.stdin.isatty():
        value = input("QQ 安装目录（Linux 如 /opt/QQ，macOS 如 /Applications/QQ.app）：").strip()
        if value:
            return resources_at(Path(value))
    raise ValueError("请用 --qq-path 指定原版 QQ 安装目录。")


def running(resources):
    # Read executable paths, never arguments that can contain account or message data.
    names = [str(resources.parent), str(resources / "app")]
    if sys.platform == "linux":
        for entry in Path("/proc").iterdir():
            if not entry.name.isdigit():
                continue
            try:
                exe = str((entry / "exe").resolve(strict=True))
            except OSError:
                continue
            if any(exe.startswith(root + "/") for root in names):
                return True
        return False
    output = subprocess.run(["/bin/ps", "-axo", "comm="], check=True, capture_output=True, text=True).stdout
    return any(line.strip().startswith(names[0] + "/") for line in output.splitlines())


def default_root(system):
    home = Path.home()
    if system == "darwin":
        return home / "Library/Containers/com.tencent.qq/Data/Documents/BetterLoaderQQNT"
    return Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share") / "BetterLoaderQQNT"


def check_state(record, resources):
    if record.get("resources") != str(resources) or record.get("format") != 1:
        raise ValueError("安装记录与 QQ 目录不匹配。")
    for key in ("original", "package", "shim"):
        if not re.fullmatch(r"[a-f0-9]{64}", record[key]):
            raise ValueError("入口备份记录无效。")
    if not isinstance(record.get("signature"), (dict, type(None))):
        raise ValueError("签名备份记录无效。")


class Recovery:
    """Keep privileged restore bytes and their authority outside the user's framework store."""

    def __init__(self, store, bundle):
        self.protected = bundle is not None and os.getuid() == 0
        self.store = (SYSTEM_RECOVERY_ROOT / setup.digest(os.fsencode(bundle))) if self.protected else store

    @contextlib.contextmanager
    def access(self, create=False):
        if not self.protected:
            yield self.store
            return
        with admin():
            # The parent is the system's /private/var/db. No user-supplied directory,
            # environment variable, or legacy record can select a privileged backup.
            parent = SYSTEM_RECOVERY_ROOT.parent
            st = parent.lstat()
            owner = os.geteuid()  # root inside admin()
            if parent.resolve() != parent or not stat.S_ISDIR(st.st_mode) or st.st_uid != owner or st.st_mode & 0o022:
                raise ValueError("系统恢复目录的上级目录不受保护。")
            for directory in (SYSTEM_RECOVERY_ROOT, self.store, self.store / "backups"):
                if create:
                    directory.mkdir(mode=0o700, exist_ok=True)
                if not directory.exists():
                    raise ValueError("缺少管理员恢复备份。请使用腾讯官方安装程序还原 QQ。")
                st = directory.lstat()
                if not stat.S_ISDIR(st.st_mode) or st.st_uid != owner or st.st_mode & 0o077:
                    raise ValueError("管理员恢复目录的归属或权限异常。")
            yield self.store

    def save(self, data):
        checksum = setup.digest(data)
        with self.access(create=True) as store:
            file = setup.plain(store / "backups" / checksum)
            if self.protected:
                self.check_file(file, missing_ok=True)
            if file.exists():
                if setup.read_file(file) != data:
                    raise ValueError("入口备份已损坏。")
            else:
                setup.atomic_write(file, data)
        return checksum

    def read(self, checksum):
        if not isinstance(checksum, str) or not re.fullmatch(r"[a-f0-9]{64}", checksum):
            raise ValueError("备份标识无效。")
        with self.access() as store:
            file = store / "backups" / checksum
            if self.protected:
                self.check_file(file)
            data = setup.read_file(file)
        if setup.digest(data) != checksum:
            raise ValueError("入口备份校验失败。")
        return data

    @staticmethod
    def check_file(path, missing_ok=False):
        try:
            st = path.lstat()
        except FileNotFoundError:
            if missing_ok:
                return
            raise ValueError("缺少管理员恢复文件，请使用腾讯官方安装程序还原 QQ。") from None
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid() or st.st_nlink != 1 or st.st_mode & 0o077:
            raise ValueError("管理员恢复文件的类型、归属或权限异常。")

    def attest(self, release_id, state):
        if self.protected:
            with self.access(create=True) as store:
                path = store / (release_id + ".receipt")
                body = setup.json_bytes(state)
                self.check_file(path, missing_ok=True)
                if path.exists():
                    if setup.read_file(path) != body:
                        raise ValueError("管理员恢复记录发生冲突。")
                else:
                    setup.atomic_write(path, body)

    def record(self, resources, release_id, state):
        if not re.fullmatch(r"[a-f0-9]{32}", release_id):
            raise ValueError("恢复版本标识无效。")
        if self.protected:
            with self.access() as store:
                receipt = store / (release_id + ".receipt")
                self.check_file(receipt)
                original_state = setup.read_file(receipt)
                if original_state != setup.json_bytes(state):
                    raise ValueError("缺少匹配的管理员恢复记录。请使用腾讯官方安装程序还原 QQ。")
                state = json.loads(original_state)
        record = state["native"]
        check_state(record, resources)
        return record


def mac_bundle(resources):
    if resources.parent.name == "Contents" and resources.parent.parent.suffix == ".app":
        return resources.parent.parent
    return None


def read_qq_package(package, bundle, system):
    raw = setup.read_file(package)
    vendor = json.loads(raw)
    if not isinstance(vendor, dict):
        raise ValueError("所选目录缺少 QQ 的应用信息。")
    name = vendor.get("name")
    product = vendor.get("productName")
    author = vendor.get("author")
    if isinstance(author, dict):
        author = author.get("name")
    # A directory named QQ (or the presence of an Electron archive) is not an identity.
    if (not isinstance(name, str) or name.casefold() not in ("qq", "qq-chat")
            or (product is not None and product != "QQ")
            or (author is not None and (not isinstance(author, str) or author.strip().casefold() not in TENCENT_PUBLISHERS))
            or not isinstance(vendor.get("version"), str) or not vendor["version"]
            or not isinstance(vendor.get("main"), str) or not vendor["main"]):
        raise ValueError("所选应用不是可识别的腾讯 QQ。")
    if system == "darwin":
        if bundle is None:
            raise ValueError("请选择腾讯 QQ 的 .app 应用。")
        try:
            info = plistlib.loads(setup.read_file(bundle / "Contents/Info.plist"))
        except plistlib.InvalidFileException:
            raise ValueError("macOS 应用信息无法解析。") from None
        if not isinstance(info, dict) or info.get("CFBundleIdentifier") != "com.tencent.qq" or info.get("CFBundleExecutable") != "QQ":
            raise ValueError("macOS 应用标识与腾讯 QQ 不符。")
    elif product != "QQ" or not author:
        raise ValueError("应用的产品名称或发布者与腾讯 QQ 不符。")
    return raw, vendor


def signature_files(bundle):
    info = plistlib.loads(setup.read_file(bundle / "Contents/Info.plist"))
    name = info["CFBundleExecutable"]
    if name != "QQ":
        raise ValueError("QQ 可执行文件名称无效。")
    executable = setup.plain(bundle / "Contents/MacOS") / name
    files = [executable]
    signature = setup.plain(bundle / "Contents/_CodeSignature")
    if signature.exists():
        for item in signature.rglob("*"):
            setup.plain(item)
            if item.is_file():
                files.append(item)
            elif not item.is_dir():
                raise ValueError("QQ 签名目录包含非常规文件。")
    return files


def verify_original_bundle(bundle):
    # App Store distribution or a Developer ID certificate issued to Tencent.
    requirement = ('identifier "com.tencent.qq" and (anchor apple or (anchor apple generic and '
                   '(certificate leaf[subject.O] = "Tencent Technology (Shanghai) Company Limited" or '
                   'certificate leaf[subject.O] = "Tencent Technology (Shenzhen) Company Limited")))')
    try:
        subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "-R=" + requirement, str(bundle)], check=True)
    except subprocess.CalledProcessError as error:
        raise ValueError("QQ 原始签名或发布者校验失败。请从腾讯或 Mac App Store 重新安装 QQ。") from error


def check_admin_targets(bundle, marker):
    # Do not follow a user's directory or symlink during a system-level repair.
    directories = {bundle, *bundle.parents, bundle / "Contents", bundle / "Contents/MacOS",
                   bundle / "Contents/Resources", marker.parent}
    for directory in (bundle / "Contents/_CodeSignature", marker):
        if directory.exists() or directory.is_symlink():
            directories.add(directory)
    files = {bundle / "Contents/Info.plist", marker.parent / "package.json", *signature_files(bundle)}
    for file in files:
        directories.update(file.parents)
        st = file.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o022:
            raise ValueError("QQ 原始文件的归属或权限不适用于管理员恢复。")
    for directory in directories:
        st = directory.lstat()
        trusted_group = st.st_gid == 0 or (directory == Path("/Applications") and st.st_gid == 80)
        if (not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o002
                or (st.st_mode & 0o020 and not trusted_group)):
            raise ValueError("管理员恢复要求 QQ 所在目录由系统管理。个人目录中的 QQ 请以普通用户操作。")


def capture_signature(bundle, recovery):
    if not bundle:
        return None
    result = {}
    for file in signature_files(bundle):
        if file.resolve() != file:
            raise ValueError("QQ 签名文件包含链接。")
        result[file.relative_to(bundle).as_posix()] = {
            "hash": recovery.save(setup.read_file(file)), "mode": file.stat().st_mode & 0o777
        }
    return result


def signature_plan(bundle, recovery, snapshot):
    if not bundle or snapshot is None:
        return None
    executable = signature_files(bundle)[0].relative_to(bundle).as_posix()
    if executable not in snapshot:
        raise ValueError("恢复备份缺少 QQ 可执行文件。")
    # Check every source and destination before replacing even the first file.
    prepared = []
    for name, info in snapshot.items():
        if name != executable and not name.startswith("Contents/_CodeSignature/"):
            raise ValueError("签名备份路径无效。")
        if any(part in ("", ".", "..") for part in name.split("/")):
            raise ValueError("签名备份路径无效。")
        file = bundle / name
        if file.resolve() != file or (file.exists() and not file.is_file()):
            raise ValueError("签名恢复目标已被替换。")
        if type(info["mode"]) is not int or not 0 <= info["mode"] <= 0o777:
            raise ValueError("签名备份权限无效。")
        prepared.append((file, recovery.read(info["hash"]), info["mode"]))
    return prepared


def restore_signature(bundle, prepared):
    if prepared is None:
        return
    keep = {file for file, _, _ in prepared}
    for file, data, mode in prepared:
        file.parent.mkdir(parents=True, exist_ok=True)
        setup.atomic_write(file, data, mode)
    signature = bundle / "Contents/_CodeSignature"
    if signature.exists():
        for file in signature.rglob("*"):
            if file.is_file() and file not in keep:
                setup.plain(file).unlink()
        for folder in sorted(signature.rglob("*"), reverse=True):
            if folder.is_dir() and not any(folder.iterdir()):
                folder.rmdir()
        if not any(signature.iterdir()):
            signature.rmdir()


def sign(bundle):
    if bundle:
        try:
            subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-",
                            "--preserve-metadata=identifier,entitlements,flags,runtime", str(bundle)], check=True)
            subprocess.run(["/usr/bin/codesign", "--verify", "--strict", str(bundle)], check=True)
        except subprocess.CalledProcessError as error:
            raise ValueError("macOS 本地签名失败，已准备恢复原入口。") from error


@contextlib.contextmanager
def admin():
    saved = os.geteuid()
    if os.getuid() == 0:
        os.seteuid(0)
    try:
        yield
    finally:
        if os.geteuid() != saved:
            os.seteuid(saved)


def require_access(resources, bundle):
    locations = [resources / "app"]
    if bundle:
        locations.extend(signature_files(bundle))
    if all(os.access(folder, os.W_OK) for folder in locations):
        return
    if os.getuid() == 0:
        return
    print(f"需要管理员权限配置 QQ 入口：{resources}", flush=True)
    command = ["/usr/bin/sudo", sys.executable, "-I", str(setup.KIT / "tools/install_posix.py"), *sys.argv[1:]]
    raise SystemExit(subprocess.call(command))


def run_native(args, system=None):
    system = system or sys.platform
    resources = locate(args, system)
    if resources is None:
        setup.run(args)
        return
    app = setup.plain(resources / "app")
    package = setup.plain(app / "package.json")
    bundle = mac_bundle(resources)
    _, vendor = read_qq_package(package, bundle, system)
    if (resources / "app.asar").exists():
        raise ValueError("QQ 目录已有 app.asar 启动包，请先恢复原始入口。")

    marker = setup.plain(app / ".betterloader")
    selected = ENTRY.fullmatch(vendor["main"])
    # The locator remains alongside QQ so later invocations can find a custom data root.
    locator = marker / "location.json"
    existing_root = Path(setup.read_json(locator)["root"]) if locator.exists() else None
    root = (args.destination or existing_root or default_root(system)).expanduser().resolve()
    if root in (Path("/"), Path.home().resolve(), resources.parent) or resources.parent in root.parents or setup.KIT == root or setup.KIT in root.parents:
        raise ValueError("请为框架选择独立的用户目录。")
    if args.action != "install" and not selected:
        if args.action == "check":
            raise ValueError("当前 QQ 未接入 BetterLoader。")
        print("当前 QQ 未接入 BetterLoader。")
        return
    if selected and not existing_root:
        raise ValueError("QQ 入口缺少框架位置记录。")
    if existing_root and args.destination and root != existing_root.resolve():
        raise ValueError("当前 QQ 已有框架目录，请用卸载命令恢复入口后重新选择安装位置。")
    if args.action != "check":
        if running(resources):
            raise ValueError("请先正常退出 QQ，再运行安装脚本。")
        if bundle and not selected and not marker.exists():
            verify_original_bundle(bundle)
        require_access(resources, bundle)
        if bundle and os.getuid() == 0:
            check_admin_targets(bundle, marker)
        root.mkdir(parents=True, exist_ok=True)
    if root.stat().st_uid != os.geteuid():
        raise ValueError("框架目录不属于当前用户。")
    store = setup.plain(root / setup.STORE)
    for folder in (store, store / "releases", store / "backups"):
        setup.plain(folder)
        if args.action != "check":
            folder.mkdir(exist_ok=True)
    lock = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    app_lock = None
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        app_lock = os.open(app, os.O_RDONLY | os.O_DIRECTORY)
        fcntl.flock(app_lock, fcntl.LOCK_EX)
        vendor_bytes, vendor = read_qq_package(package, bundle, system)
        selected = ENTRY.fullmatch(vendor["main"])
        manage_native(args, resources, bundle, vendor_bytes, vendor, root, store, marker, selected, system)
    finally:
        if app_lock is not None:
            os.close(app_lock)
        os.close(lock)


def manage_native(args, resources, bundle, before, vendor, root, store, marker, selected, system):
    package = resources / "app/package.json"
    current = selected.group(1) if selected else None
    record = None
    recovery = Recovery(store, bundle)
    if args.action == "check" and not current:
        raise ValueError("当前 QQ 未接入 BetterLoader。")
    if current:
        folder, state = setup.inspect_release(store, current)
        record = recovery.record(resources, current, state)
        if setup.digest(before) != record["package"]:
            raise ValueError("QQ 入口配置已变化，请核对当前版本。")
        if setup.digest(setup.read_file(marker / (current + ".cjs"))) != record["shim"]:
            raise ValueError("框架启动文件已变化，请重新解压安装包后修复。")
    elif marker.exists():
        # A previous process can stop after writing a shim but before switching main.
        for file in marker.iterdir():
            if file.name == "location.json":
                continue
            if not re.fullmatch(r"[a-f0-9]{32}\.cjs", file.name):
                raise ValueError("入口目录中存在其他文件，请核对 QQ 安装位置。")
            _, pending = setup.inspect_release(store, file.stem)
            record = recovery.record(resources, file.stem, pending)
            if recovery.read(record["original"]) != before or setup.digest(setup.read_file(file)) != record["shim"]:
                raise ValueError("残留入口与当前 QQ 不一致。")
        removals = removal_plan(marker, store, resources, recovery)
        if record:
            prepared = signature_plan(bundle, recovery, record["signature"])
            with admin():
                restore_signature(bundle, prepared)
        cleanup_entries(marker, removals)
        record = None

    if args.action == "check":
        version = setup.verify_release(folder, state)
        if bundle:
            try:
                subprocess.run(["/usr/bin/codesign", "--verify", "--strict", str(bundle)], check=True)
            except subprocess.CalledProcessError as error:
                raise ValueError("QQ 的本地签名校验失败，请重新运行安装命令。") from error
        print(f"BetterLoader {version} · QQ {vendor['version']} · {state['profile']}")
        return

    # Save the presently selected state before modifying QQ, including its signature.
    if bundle and not current:
        verify_original_bundle(bundle)
    signature = capture_signature(bundle, recovery)
    original = record["original"] if record else recovery.save(before)
    original_signature = record["signature"] if record else signature
    package_mode = package.stat().st_mode & 0o777
    if args.action in ("uninstall", "rollback"):
        if not current:
            print("当前 QQ 未接入 BetterLoader。")
            return
        if args.action == "rollback" and state["previous"]:
            previous = state["previous"]
            previous_folder, previous_state = setup.inspect_release(store, previous)
            setup.verify_release(previous_folder, previous_state)
            prior = recovery.record(resources, previous, previous_state)
            target = recovery.read(prior["package"])
            if setup.digest(setup.read_file(marker / (previous + ".cjs"))) != prior["shim"]:
                raise ValueError("上个版本的启动文件已损坏。")
        else:
            target = recovery.read(original)
        restore_original = target == recovery.read(original)
        if restore_original:
            removals = removal_plan(marker, store, resources, recovery)
        switch(package, target, before, package_mode, bundle, recovery, signature,
               original_signature if restore_original else None, restore_original)
        if restore_original:
            cleanup_entries(marker, removals)
            if recovery.protected:
                verify_original_bundle(bundle)
        print("已恢复 QQ 入口。请正常启动 QQ。")
        return

    inventory, raw = setup.read_inventory(setup.KIT, setup.PIN)
    host_main = state.get("hostMain", ORIGINAL_MAIN) if current else vendor["main"]
    if not current and host_main != ORIGINAL_MAIN:
        # Preserve a former loader's bytes for uninstall, but continue QQ directly.
        if (resources / "app/application.asar").is_file():
            host_main = ORIGINAL_MAIN
        else:
            raise ValueError("请先恢复 QQ 的原始启动入口。")
    if host_main != ORIGINAL_MAIN:
        raise ValueError("QQ 原始启动入口不匹配。")
    profile = select_profile(args, state if current else None, system)
    if profile == store or store in profile.parents or profile == setup.KIT or setup.KIT in profile.parents:
        raise ValueError("请将插件数据放在框架版本目录以外。")
    if profile.exists() and not profile.is_dir():
        raise ValueError("插件数据路径不是文件夹。")
    if current:
        try:
            version = setup.verify_release(folder, state)
        except (OSError, ValueError):
            previous = state["previous"]
        else:
            if state["inventory"] == setup.PIN and state["profile"] == str(profile):
                if bundle:
                    switch(package, before, before, package_mode, bundle, recovery, signature)
                print(f"已安装 BetterLoader {version}。")
                return
            previous = current
    else:
        previous = None
    state = {"format": 1, "inventory": setup.PIN, "previous": previous, "original": None,
             "profile": str(profile), "hostMain": host_main}
    release_id = setup.stage_release(store / "releases", state, inventory, raw)
    folder = store / "releases" / release_id
    shim = ("module.exports = require(" + json.dumps(str(folder / setup.BOOT), ensure_ascii=True) + ");\n").encode()
    native_vendor = {**vendor, "main": f"./.betterloader/{release_id}.cjs"}
    target = setup.json_bytes(native_vendor)
    state["native"] = {"format": 1, "resources": str(resources), "original": original,
                       "package": recovery.save(target), "shim": setup.digest(shim), "signature": original_signature}
    recovery.attest(release_id, state)
    setup.atomic_write(folder / "install.json", setup.json_bytes(state))
    with admin():
        setup.plain(marker).mkdir(exist_ok=True, mode=0o755)
        marker.chmod(0o755)
        setup.atomic_write(marker / "location.json", setup.json_bytes({"root": str(root)}), 0o644)
        setup.atomic_write(marker / (release_id + ".cjs"), shim, 0o644)
    try:
        switch(package, target, before, package_mode, bundle, recovery, signature)
    except BaseException:
        with admin():
            (marker / (release_id + ".cjs")).unlink(missing_ok=True)
            if not current:
                (marker / "location.json").unlink(missing_ok=True)
                if not any(marker.iterdir()):
                    marker.rmdir()
        raise
    print(f"已安装 BetterLoader {inventory['version']} · 插件目录：{profile}\n正常启动 QQ，在设置侧栏打开 BetterLoaderQQNT。")


def select_profile(args, state, system):
    if args.profile:
        return args.profile.expanduser().resolve()
    if state:
        return Path(state["profile"])
    if os.environ.get("LITELOADERQQNT_PROFILE"):
        return Path(os.environ["LITELOADERQQNT_PROFILE"]).expanduser().resolve()
    home = Path.home()
    candidates = ([home / "Library/Containers/com.tencent.qq/Data/Documents/LiteLoaderQQNT"] if system == "darwin"
                  else [Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config") / "LiteLoaderQQNT",
                        home / ".local/share/LiteLoaderQQNT"])
    found = [p.resolve() for p in candidates if (p / "plugins").is_dir()]
    if len(set(found)) > 1:
        raise ValueError("找到多个旧插件目录，请用 --profile 指定。")
    return found[0] if found else default_root(system)


def switch(package, target, before, mode, bundle, recovery, signature, original_signature=None, restore_original=False):
    rollback = signature_plan(bundle, recovery, signature)
    original = signature_plan(bundle, recovery, original_signature) if restore_original else None
    with admin():
        if setup.read_file(package) != before:
            raise ValueError("QQ 配置在安装期间已变化。")
        try:
            setup.atomic_write(package, target, mode)
            if restore_original:
                restore_signature(bundle, original)
            else:
                sign(bundle)
        except BaseException:
            setup.atomic_write(package, before, mode)
            restore_signature(bundle, rollback)
            raise


def removal_plan(marker, store, resources, recovery):
    # Resolve user-owned records without elevation. Authenticate each entry
    # for this application before a privileged removal.
    entries = []
    for entry in marker.iterdir():
        if not re.fullmatch(r"[a-f0-9]{32}\.cjs", entry.name):
            continue
        _, state = setup.inspect_release(store, entry.stem)
        record = recovery.record(resources, entry.stem, state)
        if setup.digest(setup.read_file(entry)) != record["shim"]:
            raise ValueError("框架入口已变化，已停止恢复。")
        entries.append(entry)
    return entries


def cleanup_entries(marker, entries):
    with admin():
        for entry in entries:
            setup.plain(entry).unlink()
        setup.plain(marker / "location.json").unlink(missing_ok=True)
        if not any(marker.iterdir()):
            marker.rmdir()
