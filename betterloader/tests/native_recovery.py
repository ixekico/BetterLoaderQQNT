"""QQ identity and administrator recovery checks, using local files only."""
import contextlib
import copy
import json
import os
from pathlib import Path
import plistlib
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/setup"))
import native_posix as native


class MacRecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="bl-recovery-")
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.bundle = base / "QQ.app"
        contents = self.bundle / "Contents"
        self.exe = contents / "MacOS/QQ"
        self.seal = contents / "_CodeSignature/CodeResources"
        self.plist = contents / "Info.plist"
        for file, data in ((self.exe, b"original executable"), (self.seal, b"original seal")):
            file.parent.mkdir(parents=True)
            file.write_bytes(data)
        self.plist.write_bytes(plistlib.dumps({"CFBundleIdentifier": "com.tencent.qq", "CFBundleExecutable": "QQ"}))
        self.resources = contents / "Resources"
        self.package = self.resources / "app/package.json"
        self.package.parent.mkdir(parents=True)
        self.package.write_text('{"name":"qq-chat","productName":"QQ","version":"1","main":"original"}')
        self.user = base / "user"
        (self.user / "backups").mkdir(parents=True)
        system = base / "system"
        system.mkdir(mode=0o700)
        self.vault = system / "BetterLoaderQQNT-recovery"
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(native, "SYSTEM_RECOVERY_ROOT", self.vault))
        # Stand in for privilege separation on unprivileged CI; the backing files
        # still use the OS owner and permissions. No system path or signature tool is used.
        self.stack.enter_context(patch.object(native.os, "getuid", return_value=0))
        self.stack.enter_context(patch.object(native, "admin", contextlib.nullcontext))
        self.recovery = native.Recovery(self.user, self.bundle)
        self.release = "1" * 32

    def record(self):
        signature = native.capture_signature(self.bundle, self.recovery)
        checksum = self.recovery.save(self.package.read_bytes())
        return {"previous": None, "native": {"format": 1, "resources": str(self.resources),
                "original": checksum, "package": checksum, "shim": "f" * 64, "signature": signature}}

    def test_legacy_user_backups_cannot_become_trusted_on_restore(self):
        state = {"native": {"resources": str(self.resources), "signature": {}}}
        (self.user / "install.json").write_text(json.dumps(state))
        with self.assertRaisesRegex(ValueError, "管理员恢复"):
            self.recovery.record(self.resources, self.release, state)
        self.assertFalse(self.vault.exists())
        self.assertEqual(self.exe.read_bytes(), b"original executable")

    def test_protected_receipt_binds_release_state_and_application(self):
        state = self.record()
        self.recovery.attest(self.release, state)
        change = copy.deepcopy(state)
        change["previous"] = "a" * 32
        for resources, release, item in [(self.resources, self.release, change),
                                         (self.resources, "2" * 32, state),
                                         (self.resources.parent, self.release, state)]:
            with self.subTest(release=release, resources=resources), self.assertRaises(ValueError):
                self.recovery.record(resources, release, item)
        self.assertEqual(self.recovery.record(self.resources, self.release, state), state["native"])
        seal = self.recovery.store / (self.release + ".receipt")
        seal.chmod(0o666)
        with self.assertRaisesRegex(ValueError, "权限"):
            self.recovery.record(self.resources, self.release, state)

    def test_restore_uses_only_protected_bytes_and_checks_all_files_first(self):
        state = self.record()
        self.recovery.attest(self.release, state)
        record = self.recovery.record(self.resources, self.release, state)
        snap = record["signature"]
        seal_hash = snap["Contents/_CodeSignature/CodeResources"]["hash"]
        private_copy = self.recovery.store / "backups" / seal_hash
        (self.user / "backups" / seal_hash).write_bytes(b"untrusted copy")
        self.exe.write_bytes(b"current executable")
        self.seal.write_bytes(b"current seal")
        private_copy.write_bytes(b"incomplete")
        with patch.object(native.setup, "atomic_write") as write, self.assertRaisesRegex(ValueError, "校验"):
            native.switch(self.package, b"restore target", self.package.read_bytes(), 0o644, self.bundle,
                          self.recovery, None, original_signature=snap, restore_original=True)
        write.assert_not_called()
        self.assertEqual(self.exe.read_bytes(), b"current executable")
        self.assertEqual(self.seal.read_bytes(), b"current seal")
        private_copy.write_bytes(b"original seal")
        native.restore_signature(self.bundle, native.signature_plan(self.bundle, self.recovery, snap))
        self.assertEqual(self.exe.read_bytes(), b"original executable")
        self.assertEqual(self.seal.read_bytes(), b"original seal")

    def test_protected_store_rejects_links_and_writable_directories(self):
        self.vault.symlink_to(self.user, target_is_directory=True)
        with self.assertRaises(ValueError):
            self.recovery.save(b"data")
        self.assertEqual(list((self.user / "backups").iterdir()), [])
        self.vault.unlink()
        value = self.recovery.save(b"data")
        blob = self.recovery.store / "backups" / value
        blob.unlink()
        blob.symlink_to(self.exe)
        with self.assertRaisesRegex(ValueError, "类型"):
            self.recovery.read(value)
        self.recovery.store.chmod(0o777)
        with self.assertRaisesRegex(ValueError, "权限"):
            self.recovery.save(b"other")

    def test_mac_target_requires_the_qq_bundle_identifier(self):
        self.assertTrue(native.read_qq_package(self.package, self.bundle, "darwin"))
        self.plist.write_bytes(plistlib.dumps({"CFBundleIdentifier": "test.other", "CFBundleExecutable": "QQ"}))
        with self.assertRaisesRegex(ValueError, "应用标识"):
            native.read_qq_package(self.package, self.bundle, "darwin")
        with self.assertRaisesRegex(ValueError, "应用"):
            native.read_qq_package(self.package, None, "darwin")

    def test_original_signature_must_pass_vendor_and_bundle_requirements(self):
        with patch.object(native.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "codesign")) as verify:
            with self.assertRaisesRegex(ValueError, "原始签名"):
                native.verify_original_bundle(self.bundle)
        args, kwargs = verify.call_args
        self.assertTrue(kwargs["check"])
        self.assertIn("--verify", args[0])
        self.assertIn('identifier "com.tencent.qq"', args[0][-2])
        self.assertIn(str(self.bundle), args[0])
        self.assertFalse(self.vault.exists())


if __name__ == "__main__":
    unittest.main()
