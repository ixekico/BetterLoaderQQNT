#!/usr/bin/env python3
"""Prepare a known upstream ZIP for a local v4 installation. Standard library only."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import zipfile

LIMIT = 64 * 1024 * 1024
STAMP = (1980, 1, 1, 0, 0, 0)
RECEIPT = 'betterloader-integrity.json'
LOCKS = Path(__file__).resolve().parents[1] / 'catalog' / 'pack-locks.json'
RESERVED = re.compile(r'^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)', re.I)
DEV_DIRS = {'.git', '.github', '.vscode', '.idea', '__MACOSX'}


def local_name(name):
    parts = name.split('/')
    if any(not p or p in {'.', '..'} or p.endswith((' ', '.')) or RESERVED.match(p)
           or re.search(r'[\x00-\x1f\\:"<>|?*]', p) for p in parts):
        raise ValueError('不支持的包内路径：' + name)
    return name


def prepare(source, output, expected_hash):
    if source.stat().st_size > LIMIT:
        raise ValueError('输入包超过 64 MiB')
    payload = source.read_bytes()
    if hashlib.sha256(payload).hexdigest() != expected_hash:
        raise ValueError('原包 SHA-256 与锁定版本不符')
    with zipfile.ZipFile(io.BytesIO(payload)) as upstream:
        members = upstream.infolist()
        if len(members) > 10000 or sum(m.file_size for m in members) > 4 * LIMIT:
            raise ValueError('插件包超出文件数量或大小限制')
        files, folded, kinds = {}, set(), {}
        for m in members:
            name = local_name(m.filename.removesuffix('/'))
            mode = stat.S_IFMT(m.external_attr >> 16)
            if mode not in {0, stat.S_IFREG, stat.S_IFDIR} or m.flag_bits & 1:
                raise ValueError('仅支持未加密的普通文件和目录')
            key = name.casefold()
            if key in folded:
                raise ValueError('包内存在大小写重名：' + name)
            folded.add(key)
            kinds[key] = m.is_dir()
            if not m.is_dir():
                files[name] = m
        if any(any(kinds.get('/'.join(k.split('/')[:i])) is False
                   for i in range(1, k.count('/') + 1)) for k in kinds):
            raise ValueError('同一路径既是文件又是目录')
        if 'manifest.json' in files:
            prefix = ''
        else:
            wrappers = [n[:-len('manifest.json')] for n in files
                        if n.count('/') == 1 and n.endswith('/manifest.json') and not n.startswith('__MACOSX/')]
            if len(wrappers) != 1:
                raise ValueError('没有唯一的一级插件清单，请选成品 ZIP')
            prefix = wrappers[0]
        meta = files[prefix + 'manifest.json']
        if meta.file_size > 128 * 1024:
            raise ValueError('清单超过 128 KiB')
        manifest = json.loads(upstream.read(meta).decode('utf-8-sig'))
        if manifest['manifest_version'] != 4:
            raise ValueError('仅支持 manifest v4')
        required = {'manifest.json'}
        for p in (manifest.get('injects') or {}).values():
            if p is not None:
                while p.startswith('./'):
                    p = p[2:]
                required.add(local_name(p))
        transfer, skipped = {}, []
        for n, member in files.items():
            if not n.startswith(prefix):
                if n.split('/')[0] != '__MACOSX' and n.split('/')[-1] != '.DS_Store':
                    raise ValueError('包在插件根目录外还有文件，请人工检查')
                skipped.append(n)
                continue
            name = n[len(prefix):]
            parts = name.split('/')
            if parts[0] in DEV_DIRS or parts[-1] in {'.DS_Store', 'Thumbs.db'}:
                skipped.append(name)
                continue
            if name.casefold() == RECEIPT:
                raise ValueError('输入已经自带入口指纹，请从锁定的原包开始')
            transfer[name] = member
        absent = required.difference(transfer)
        if absent:
            raise ValueError('缺少可分发入口：' + ', '.join(sorted(absent)))
        receipts = {p: hashlib.sha256(upstream.read(transfer[p])).hexdigest() for p in sorted(required)}
        note = (json.dumps({'version': 1, 'algorithm': 'sha256', 'files': receipts}, ensure_ascii=False,
                           sort_keys=True, separators=(',', ':')) + '\n').encode()
        generated = io.BytesIO()
        with zipfile.ZipFile(generated, 'w') as packed:
            for name in sorted([*transfer, RECEIPT]):
                info = zipfile.ZipInfo(name, STAMP)
                info.create_system = 3
                executable = name in transfer and (transfer[name].external_attr >> 16) & 0o111
                info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
                content = note if name == RECEIPT else upstream.read(transfer[name])
                packed.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        data = generated.getvalue()
        # Read the finished artifact, checking every retained file including all licenses.
        with zipfile.ZipFile(io.BytesIO(data)) as packed:
            if not all(packed.read(n) == upstream.read(m) for n, m in transfer.items()):
                raise ValueError('重打包改变了原始内容')
        with output.open('xb') as handle:
            handle.write(data)
    return {'slug': manifest['slug'], 'version': manifest['version'], 'inputSha256': expected_hash,
            'packedSha256': hashlib.sha256(data).hexdigest(), 'inputBytes': len(payload),
            'packedBytes': len(data), 'rootLifted': bool(prefix), 'filesKept': len(transfer),
            'filesRemoved': len(skipped), 'protected': sorted(receipts)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='认出锁定的上游 ZIP，生成独立的新包；不安装、不运行、不联网。')
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path, help='新的 ZIP 文件名，不能覆盖已有文件')
    args = parser.parse_args()
    if args.input.stat().st_size > LIMIT:
        parser.exit(2, '输入包超过 64 MiB\n')
    digest = hashlib.sha256(args.input.read_bytes()).hexdigest()
    known = {row['inputSha256'] for row in json.loads(LOCKS.read_text(encoding='utf-8'))['packages']}
    if digest not in known:
        parser.exit(2, '未收录这份上游 ZIP 的 SHA-256，不写入文件。\n')
    try:
        print(json.dumps(prepare(args.input, args.output, digest), ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        parser.exit(2, str(error) + '\n')
