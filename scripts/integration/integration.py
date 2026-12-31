"""原生页面测试入口：按场景选择运行，默认运行全部常规场景。

示例：
  python3 scripts/integration/integration.py --list
  python3 scripts/integration/integration.py workspace
  python3 scripts/integration/integration.py diff repos
  python3 scripts/integration/integration.py write
  python3 scripts/integration/integration.py --shots
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT

os.chdir(ROOT)
sys.path.insert(0, str(Path(__file__).resolve().parent))

from scenarios import (  # noqa: E402
    DEFAULT_SCENARIOS,
    SCENARIOS,
    SHOTS_SCENARIOS,
    WRITE_SCENARIOS,
)
from scenarios.common import run_preview  # noqa: E402

GALLERY = """
await app.setViewport(1140,740)
await app.screenshot("files.local/shots/gallery.png")
await app.press("Git details")
await app.waitUntil(() => app.texts().includes("1a527a90"))
await app.waitUntil(() => app.texts().includes("Push…"))
await app.screenshot("files.local/shots/gallery-git.png")
await app.press("Diff Viewer")
await app.wait(300)
await app.screenshot("files.local/shots/diff-word.png")
await app.press("Character")
await app.press("Switch to unified diff")
await app.setColorScheme("dark")
await app.wait(300)
await app.screenshot("files.local/shots/diff-char-dark.png")
await app.press("File Tree")
await app.waitUntil(() => app.texts().includes("+36"))
await app.screenshot("files.local/shots/gallery-files-dark.png")
await app.press("Git Blame")
await app.waitFor("Blame code")
await app.waitFor("Line commit 1")
await app.press("Line commit 1")
await app.waitFor("Commit abc12345")
await app.scroll("id:blame-rail", 600)
await app.waitFor("Line commit 36")
await app.press("Blame example")
await app.press("File error")
await app.waitFor("File unavailable")
await app.press("Retry")
await app.waitFor("Line commit 1")
await app.press("Controls")
await app.press("Dialogs")
await app.press("Mixed changes")
await app.waitFor("Discard Changes")
await app.keyboard.press("escape")
await app.press("Disabled confirmation")
await app.keyboard.press("enter")
await app.waitFor("Discard Changes")
await app.press("Cancel")
await app.press("NSH UI")
await app.waitFor("Keyboard shortcuts")
await app.waitFor("Release candidate")
await app.press("Reset paths")
await app.waitFor("Reset tool paths?")
await app.keyboard.press("enter")
await app.waitFor("Resets · 1")
await app.clear("Example Git path")
await app.waitUntil(()=>!app.count("Executable not found"))
await app.type("Example shortcut search","pu")
await app.waitFor("2 / 3")
await app.waitFor("Tool detection")
await app.press("Feedback")
await app.press("Push failure")
await app.waitFor("Copy error")
await app.press("Retry push")
await app.waitFor("Retry requested")
await app.setViewport(650,440)
await app.type("Search components","zzz")
await app.waitFor("No matching pages")
await app.press("Clear search")
await app.type("Search components","bLaMe")
await app.keyboard.press("enter")
await app.waitFor("Blame code")
await app.press("Clear search")
await app.waitFor("Dialogs")
await app.type("Search components","Commit Graph")
await app.keyboard.press("enter")
await app.waitFor("Inspect 201fe032")
await app.press("Inspect 201fe032")
await app.waitFor("201fe032 ← ac120f83, 7da7890f")
await app.press("Detached HEAD")
await app.press("Compact graph")
await app.press("Clear search")
await app.type("Search components","Changes")
await app.keyboard.press("enter")
await app.waitFor("Include group:later")
if(app.enabled("Include group:later"))throw Error("Empty list must stay disabled")
await app.press("Include work:App.tsx")
await app.press("Staging >> nth=0")
await app.waitFor("Stage work:App.tsx")
await app.press("Stage work:App.tsx")
await app.waitFor("Unstage work:App.tsx")
await app.press("Conflicts")
await app.waitFor("Resolved files")
await app.press("Clean")
await app.waitUntil(()=>app.count("Resolved files")===0)
for(const name of ["Diff Actions","Commit Editor","Commit Preview"]){
await app.press("Clear search")
await app.type("Search components",name)
await app.keyboard.press("enter")
}
await app.press("Preview logo.png")
await app.waitFor("Binary file · logo.png")
await app.press("Clear search")
"""

WORKFLOWS = """
await app.setViewport(1140,740)
for(const [name,hint] of [
  ["Repository Picker","筛选仓库、查看状态与收藏"],
  ["Branch Picker","查找本地与远程分支，预览新分支名"],
  ["Branches & Tags","切换本地、远程与标签，查看引用和附注"],
  ["Commit Details","查看合并提交、父提交与文件统计"],
  ["History Filters","组合作者和分支筛选条件，清除筛选"],
  ["Command Palette","按关键词搜索操作，查看快捷键及禁用条件"],
  ["Quick File","模糊匹配文件或输入文件名和行号"],
  ["Repository Search","按文件浏览匹配行，切换大小写与无结果状态"],
  ["File Editor","编辑本地草稿、查找、换行与还原"],
  ["Image Preview","比较两版图标、联动缩放与切换显示方式"],
  ["Markdown Preview","对照 Markdown 源文、标题、列表与代码"],
  ["SVG Preview","编辑静态图形并检查不支持的内容"],
  ["Merge Actions","逐侧接受或忽略更改，重置冲突块"],
  ["Conflict Recovery","解决冲突后继续，或确认中止与重新开始"],
  ["Git Console","检索命令、展开失败详情与清空示例日志"],
  ["Reflog","检索 HEAD 移动记录并选取恢复起点"],
  ["Stash","查看储藏内容，比较应用、弹出与删除行为"],
  ["Sync Preview","对照推送、拉取和分叉时的提交范围"],
  ["Settings","切换 Git 和性能设置，恢复示例默认值"],
  ["Updates","模拟检查频率、可用更新和离线重试"]
]){
  if(app.count("Clear search"))await app.press("Clear search")
  await app.type("Search components",name)
  await app.keyboard.press("enter")
  await app.waitFor(hint)
  if(name==="Merge Actions"){
    await app.press("Accept left")
    await app.press("Ignore right")
    await app.waitFor("Result · Left")
  }
  if(name==="Conflict Recovery"){
    await app.press("src/theme.ts")
    await app.waitFor("1 / 2 resolved")
  }
  if(name==="Updates"){
    await app.press("Offline")
    await app.press("Check sample update")
    await app.waitFor("Retry")
  }
}
await app.press("Clear search")
"""


def usage():
    print("用法: python3 scripts/integration/integration.py [--list] [--shots] [场景...]")
    print()
    print("场景:")
    for name, (description, _) in SCENARIOS.items():
        print(f"  {name:<20} {description}")
    print()
    print("组合别名: all（全部常规场景）, write（全部写入场景）, shots（截图场景）")
    print("兼容参数: --history, --write, --toolbar, --file-menu, --stress, --shots")


def main():
    args = sys.argv[1:]
    if "--list" in args:
        usage()
        return
    if any(arg in ("--help", "-h") for arg in args):
        usage()
        return
    shots = "--shots" in args
    names = []
    for arg in args:
        if arg == "--shots":
            continue
        if arg == "--history":
            names += ["history", "history-paging"]
        elif arg == "--write":
            names += WRITE_SCENARIOS
        elif arg == "--toolbar":
            names.append("toolbar")
        elif arg == "--file-menu":
            names.append("file-menu")
        elif arg == "--stress":
            names.append("stress")
        elif arg in ("all", "write", "shots"):
            names += (
                WRITE_SCENARIOS
                if arg == "write"
                else SHOTS_SCENARIOS
                if arg == "shots"
                else DEFAULT_SCENARIOS
            )
        elif arg in SCENARIOS:
            names.append(arg)
        else:
            raise SystemExit(f"未知场景或参数: {arg}\n运行 --list 查看可选场景。")
    if shots and not names:
        names = list(SHOTS_SCENARIOS)
    if not names:
        names = list(DEFAULT_SCENARIOS)
    names = list(dict.fromkeys(names))
    if shots:
        names = list(dict.fromkeys([*names, *SHOTS_SCENARIOS]))
    for name in names:
        description, run = SCENARIOS[name]
        print(f"==> {name}: {description}", flush=True)
        run(shots=shots)
    if shots:
        run_preview("tests/GalleryPreview.tsx", GALLERY)
        run_preview("tests/GalleryPreview.tsx", WORKFLOWS)


if __name__ == "__main__":
    main()
