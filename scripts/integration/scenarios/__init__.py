"""原生页面测试场景注册表。"""
from . import appearance, diff, file_menu, history, keyboard, navigation, output, repos, stress, toolbar, workspace, write

SCENARIOS = {
    "appearance": ("宽窄窗口、深浅色和密度下的工作区布局", appearance.run),
    "keyboard": ("设置、菜单、搜索与差异视图的键盘关闭顺序", keyboard.run),
    "history-dates": ("日期范围选择、手动输入与快捷日期", history.dates),
    "search-arrows": ("搜索框保留焦点并用方向键选择结果", repos.arrows),
    "repo-search": ("分支创建与全文搜索", repos.search),
    "search-preview": ("同文件多条搜索结果的预览定位", repos.search_preview),
    "search-resize": ("搜索面板右下角拖拽调整宽高", repos.search_resize),
    "write-undo": ("撤销本地提交", write.undo_commit),
    "workspace": ("工作区、暂存与提交详情", workspace.run),
    "diff": ("差异视图、工具栏与输出日志入口", diff.run),
    "output": ("Git 输出日志", output.run),
    "repos": ("多仓库切换与历史导航", repos.run),
    "history": ("历史筛选、对比与文件历史", history.history),
    "history-paging": ("大仓库历史分页与作者筛选", history.paging),
    "write-commit": write.CASES["write-commit"],
    "write-permission": write.CASES["write-permission"],
    "write-cancel": write.CASES["write-cancel"],
    "write-guarded": write.CASES["write-guarded"],
    "write-hooks": write.CASES["write-hooks"],
    "write-previous": write.CASES["write-previous"],
    "write-warnings": write.CASES["write-warnings"],
    "write-sync": write.CASES["write-sync"],
    "write-actions": write.CASES["write-actions"],
    "write-missing-tool": write.CASES["write-missing-tool"],
    "write-push-failure": write.CASES["write-push-failure"],
    "toolbar": ("变更列表工具栏", toolbar.run),
    "file-menu": ("文件右键菜单", file_menu.run),
    "history-patch": ("历史文件与目录回退和拣选", file_menu.history_patch),
    "change-lists": ("变更列表批量移动、草稿切换与追溯", file_menu.lists),
    "navigation": ("差异块导航", navigation.run),
    "stress": ("连续切换提交与仓库压力", stress.run),
}

WRITE_SCENARIOS = list(write.CASES)
DEFAULT_SCENARIOS = [name for name in SCENARIOS if name != "stress"]
SHOTS_SCENARIOS = ["workspace", "diff", "navigation"]
