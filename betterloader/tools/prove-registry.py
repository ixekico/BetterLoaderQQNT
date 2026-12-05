"""Re-run the four-file transaction on the recorded v1.5.0-beta.1 fixture."""
import difflib
import hashlib
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
folder = root / 'verification' / 'registry'
original, probe = folder / 'BASELINE.cjs', folder / 'probe.cjs'
target = root / 'src/core/plugins.js'
patch, rollback, ledger = (folder / p for p in ['registry.patch', 'ROLLBACK.sh', 'VERIFICATION.txt'])
before, after = original.read_bytes(), target.read_bytes()
sha = lambda data: hashlib.sha256(data).hexdigest()
assert sha(before) == 'acb47406bfa59917f16ad2c638b397644a7fee01b26b27c48513af5ef3cf9403'
assert before != after
events = []


def run(label, args, cwd=root):
    p = subprocess.run(list(map(str, args)), cwd=cwd, capture_output=True)
    events.append('\n'.join([label, 'cwd: ' + str(cwd), '$ ' + shlex.join(list(map(str,args))),
                             'exit: ' + str(p.returncode), 'stdout:', p.stdout.decode('utf8'),
                             'stderr:', p.stderr.decode('utf8')]))
    if p.returncode:
        raise RuntimeError(events[-1])
    return p.stdout


baseline = run('BASELINE', ['node',probe,original])
modified = run('MODIFIED', ['node',probe,target])
assert baseline != modified
patch.write_bytes(b''.join(difflib.diff_bytes(difflib.unified_diff, before.splitlines(True),
             after.splitlines(True), b'a/src/core/plugins.js', b'b/src/core/plugins.js')))
rollback.write_text('''#!/bin/sh
set -eu
[ "$#" -eq 1 ] || { echo "usage: ROLLBACK.sh TARGET_COPY" >&2; exit 2; }
[ -f "$1" ] && [ ! -L "$1" ] || { echo "expected regular file" >&2; exit 2; }
base=$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd)/BASELINE.cjs
node -e 'const f=require("node:fs"),c=require("node:crypto"),h=p=>c.createHash("sha256").update(f.readFileSync(p)).digest("hex");
const [b,t]=process.argv.slice(1);if(h(b)!=="BASE_HASH" || h(t)!=="MOD_HASH")process.exit(3);f.copyFileSync(b,t);if(h(b)!==h(t))process.exit(4)' "$base" "$1"
'''.replace('BASE_HASH',sha(before)).replace('MOD_HASH',sha(after)), encoding='utf8', newline='\n')
os.chmod(rollback,0o755)
shell = shutil.which('sh')
if not shell and os.name == 'nt':
    shell = str(Path(shutil.which('git')).resolve().parents[1] / 'bin/sh.exe')
with tempfile.TemporaryDirectory(prefix='betterloader-proof-') as tmp:
    scratch = Path(tmp)
    site = scratch / 'src/core/plugins.js'
    site.parent.mkdir(parents=True)
    shutil.copyfile(target,site)
    shutil.copyfile(target.with_name('paths.js'),site.with_name('paths.js'))
    run('RESTORE SEPARATE COPY', [shell,rollback.as_posix(),site.as_posix()])
    restored_hash = sha(site.read_bytes())
    assert restored_hash == sha(before)
    assert run('ROLLBACK', ['node',probe,site]) == baseline
    run('REAPPLY DIFF', ['git','-c','core.autocrlf=false','apply','--no-index','--whitespace=nowarn',patch], cwd=scratch)
    assert site.read_bytes() == after and target.read_bytes() == after
    target.write_bytes(site.read_bytes())
    assert run('FINAL MODIFIED', ['node',probe,target]) == modified
ledger.write_text('\n'.join([
    'BetterLoaderQQNT | diagnostic / dependency cycle',
    'Baseline git tree: 651f8b0bf631427db64ba5dcac18fee88403efa6:src/core/plugins.js',
    'Changed branch: resolvePlugins -> planPlugins; cycle members keep their own primary reason.',
    'Input: a -> b -> a, leaf -> a, healthy -> []', 'baseline sha256: ' + sha(before),
    'modified sha256: ' + sha(after), 'restored sha256: ' + restored_hash,
    *[str(p) for p in [target,patch,ledger,rollback]], '', *events, ''
]), encoding='utf8',newline='\n')
for role in [target,patch,ledger,rollback]:
    data=role.read_bytes()
    print(f'{role} | {len(data)} B | {sha(data)}')
