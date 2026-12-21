# Phase 21 内存与生命周期

使用同一份 NSH 0.10.1 macOS ARM64 交付宿主，在临时仓库运行 `python3 scripts/performance/memory.py --runner .nsh/package/review/GitUI.app/Contents/MacOS/GitUI`，下表列出追加参数。数据取自不同的独立进程，部分场景同时运行，CPU 和耗时受并发影响。Physical footprint 由 vmmap 记录，RSS 由 ps 记录，两种指标分开比较。

## 修改前

| 参数                                                         | 首次 / 中间 / 末次 Physical footprint（MiB） | 关闭窗口后（MiB）  |
| ------------------------------------------------------------ | -------------------------------------------- | ------------------ |
| `--repositories --cycles 100 --regions`                      | 37.4 / 52.6 / 65.1                           | 56.3，10 秒后 56.2 |
| `--commits --cycles 500 --regions`                           | 37.5 / 83.7 / 175.8                          | 169.8              |
| `--surface editor --cycles 100 --regions`                    | 58.7 / 163.6 / 188.3                         | 152.0              |
| `--surface merge --cycles 50 --regions`                      | 43.9 / 47.7 / 52.2                           | 46.1               |
| `--sidebar 50000 --history-size 100000 --cycles 2 --regions` | 147.3 / 124.7                                | 78.4               |

仓库测试含首次打开，两仓交替；提交测试循环首屏 200 条记录，每轮等待新详情与补丁。编辑器每轮打开 501 行文件后关闭。合并测试使用 Git 真实生成的冲突，探针直接进入完整结果三栏。大仓库覆盖 10 万条历史、5 万个受跟踪删除项、分支和提交面板切换及树形、紧凑和列表视图。文件树测试计时包含显式等待，不等于单次渲染耗时。

编辑器第 30 次打开时 RSS 为 290320 KiB。相同文件读取下，`--editor-control plain` 关闭语法高亮为 273376 KiB，`--editor-control hidden` 移除原生编辑控件为 121760 KiB。单独关闭高亮仍保留大量占用。

图片使用 `--images --image-count 50`，50 组不同颜色的双侧 3200 × 2000 像素 PNG，等待全部 100 次原生加载。修改前采样峰值 RSS 294816 KiB，关窗后 288944 KiB。
