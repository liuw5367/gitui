"""按功能或模块运行原生集成测试。

示例：
  python3 scripts/integration/run.py --list
  python3 scripts/integration/run.py workspace
  python3 scripts/integration/run.py diff repos
  python3 scripts/integration/run.py branches tag-order
  python3 scripts/integration/run.py rewrite cherry conflict
  python3 scripts/integration/run.py editor tabs
  python3 scripts/integration/run.py all
"""
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
os.chdir(ROOT)
sys.path.insert(0, str(HERE))

from scenarios import DEFAULT_SCENARIOS, SCENARIOS  # noqa: E402

SCRIPTS = {
    "compare": ("双向独有提交、同树分支与分离 HEAD", "compare.py", []),
    "linked": ("工作树与子模块", "linked.py", []),
    "askpass": ("隔离凭据助手和交互回退", "askpass.py", []),
    "history-large": ("十万条历史与跨页比较", "history_large.py", []),
    "history-details": ("提交包含分支和历史导航", "history_details.py", []),
    "startup": ("启动页面与最近仓库恢复", "startup.py", []),
    "menu": ("原生菜单快捷键与回调", "menu.py", []),
    "settings": ("设置、工具路径、仓库扫描与中文切换", "settings.py", []),
    "versions": ("文件版本、对比、追溯与恢复", "versions.py", []),
    "stash": ("储藏与还原", "stash.py", []),
    "stash-manager": ("储藏管理面板", "stash_manager.py", []),
    "media": ("二进制与图片预览", "media.py", []),
    "blob_export": ("历史文件导出和只读副本", "blob_export.py", []),
    "image_formats": ("图片格式与尺寸", "image_formats.py", []),
    "file_operations": ("文件管理写入保护", "file_operations.py", []),
    "editor": (
        "文件编辑器",
        "editor.py",
        ["basics", "external", "deleted", "manage", "markdown", "blame", "save", "tabs", "guard", "guard-save", "guard-tab"],
    ),
    "conflicts": (
        "冲突解决",
        "conflicts.py",
        ["merge", "rebase", "binary", "delete", "manual", "orphan", "cherry-pick", "revert", "advance"],
    ),
    "merge-blocks": (
        "逐块冲突解决",
        "merge_blocks.py",
        [
            "merge",
            "diff3",
            "zdiff3",
            "rebase",
            "cherry-pick",
            "stash",
            "auto",
            "auto-diff3",
            "suggestion",
            "stress",
            "inline",
            "full",
        ],
    ),
    "branches": (
        "分支、标签与远程同步",
        "branches.py",
        [
            "branch-controls",
            "fetch",
            "ref-menus",
            "remotes",
            "delete",
            "branches",
            "pull",
            "push",
            "lease",
            "integrate",
            "conflict",
            "sidebar",
            "auto-stash",
            "tag-order",
        ],
    ),
    "rewrite": (
        "历史改写、部分提交与回滚",
        "rewrite.py",
        [
            "temp_failure",
            "commit_tree",
            "retry_push",
            "reject_message",
            "independent_commit",
            "rollback_groups",
            "revert_reset",
            "edges",
            "cherry",
            "conflict",
            "reword",
            "squash",
            "interactive",
            "undo",
            "merge_pick",
            "blocked",
            "partial_lines",
            "single_line_commit",
            "workspace_cycles",
            "mode_guard",
            "message_template",
            "stash_selection",
            "list_moves",
            "hunk_lists",
            "commit_parts",
            "amend_lines",
            "push_parts",
            "dense",
            "direct",
            "direct_line",
        ],
    ),
}

ALL_MODULES = [*SCRIPTS, *SCENARIOS, "write", "shots"]


def usage():
    print("用法: python3 scripts/integration/run.py <模块> [子用例...]")
    print("      python3 scripts/integration/run.py --list")
    print("      python3 scripts/integration/run.py all")
    print()
    print("页面场景（integration.py）:")
    for name, (description, _) in SCENARIOS.items():
        print(f"  {name:<20} {description}")
    print()
    print("专项模块:")
    for name, (description, _, cases) in SCRIPTS.items():
        print(f"  {name:<20} {description}")
        if cases:
            print(f"  {'':<20} 子用例: {' '.join(cases)}")
    print()
    print("组合别名:")
    print(f"  {'write':<20} 全部写入场景: {' '.join(name for name in SCENARIOS if name.startswith('write-'))}")
    print(f"  {'shots':<20} 运行截图场景并写入 files.local/shots/")
    print()
    print("提示: 模块后可跟子用例，例如 `run.py branches tag-order`；")
    print("      多个模块可用空格分隔，例如 `run.py workspace diff`。")


def parse(tokens):
    groups = []
    for token in tokens:
        if token in ALL_MODULES:
            groups.append((token, []))
        elif groups:
            groups[-1][1].append(token)
        else:
            raise SystemExit(f"未知模块: {token}\n运行 --list 查看可选模块。")
    return groups


def run_module(name, cases):
    if name in ("write", "shots"):
        if cases:
            raise SystemExit(f"{name} 不支持子用例")
        subprocess.run(
            [sys.executable, str(HERE / "integration.py"), "--" + name],
            check=True,
        )
        return
    if name in SCENARIOS:
        if cases:
            raise SystemExit(f"页面场景不支持子用例: {name}")
        subprocess.run(
            [sys.executable, str(HERE / "integration.py"), name],
            check=True,
        )
        return
    _, script, allowed = SCRIPTS[name]
    if cases:
        unknown = [case for case in cases if allowed and case not in allowed]
        if unknown:
            raise SystemExit(f"{name} 不支持子用例: {' '.join(unknown)}")
    subprocess.run(
        [sys.executable, str(HERE / script), *cases],
        check=True,
    )


def main():
    args = sys.argv[1:]
    if not args or args[0] in ("--help", "-h"):
        usage()
        return
    if args[0] == "--list":
        usage()
        return
    if args == ["all"]:
        for name in SCRIPTS:
            print(f"==> {name}: {SCRIPTS[name][0]}", flush=True)
            run_module(name, [])
        for name in DEFAULT_SCENARIOS:
            print(f"==> {name}: {SCENARIOS[name][0]}", flush=True)
            run_module(name, [])
        return
    groups = parse(args)
    for name, cases in groups:
        label = name + (f" {' '.join(cases)}" if cases else "")
        print(f"==> {label}", flush=True)
        run_module(name, cases)


if __name__ == "__main__":
    main()
