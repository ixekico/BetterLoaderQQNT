#!/bin/sh
set -eu
base=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
if ! command -v python3 >/dev/null 2>&1; then
    printf '%s\n' '请先安装 Python 3，再运行安装脚本。' >&2
    exit 1
fi
exec python3 -I "$base/tools/install_posix.py" "$@"
