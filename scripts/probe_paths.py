"""本机测试和打包探针共用的路径，固定系统 Git 和临时目录以隔离用户环境。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NSH = ROOT / "scripts/nsh.sh"
GIT = "/usr/bin/git"
TEMP = "/private/tmp"
SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
