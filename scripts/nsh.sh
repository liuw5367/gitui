#!/bin/sh
# 测试与发布共用入口。部分探针会精简 PATH，不能为寻找 NSH 重新引入其他工具。
set -eu
if [ -n "${NSH_BIN:-}" ]; then
  exec "$NSH_BIN" "$@"
fi
if command -v nsh >/dev/null 2>&1; then
  exec nsh "$@"
fi
for cli in /opt/homebrew/bin/nsh /usr/local/bin/nsh; do
  if [ -x "$cli" ]; then
    exec "$cli" "$@"
  fi
done
echo 'NSH not found. Set NSH_BIN to the absolute path of the nsh executable.' >&2
exit 127
