# GitUI Desktop

macOS 原生 TSX 应用，使用 Apple Silicon Homebrew NSH 0.10.1。进入本目录运行 `nsh run`。不依赖应用层 Rust 或 Node。支持本地仓库浏览、工作区操作、提交、分支管理及远程同步。

[应用设置](SETTINGS_DESIGN.md)（默认 ⌘,）支持外观与本机字体、快捷键、编辑器与差异预览、仓库扫描、Git 和 hooks 工具、提交与同步偏好、历史加载上限及 NSH 原生更新。顶部已移除分支旁的哈希和复制按钮。冲突状态行集中显示冲突数量与处理入口，解决后显示继续操作。

## 文件编辑与显示设置

工具栏的 Open file editor 可编辑当前工作树的 UTF-8 普通文件。按 ⌘S 保存，保留已有暂存内容。关闭编辑面板会保留当前仓库会话内的草稿，关闭仓库或窗口会清空。Diff options 与 Editor options 共用字体、字号、行距、换行、行号和语法高亮设置。详见[编辑器设计](EDITOR_DESIGN.md)。

## 浏览仓库

- ⌘O 使用固定的 macOS choose folder 脚本选目录，或在 Welcome 输入绝对路径。支持工作树子目录。⌘K 搜索最近仓库，Esc 关闭。只在打开成功后更新最近 20 个工作树，下次恢复首项。
- Changes 默认显示 Default Changelist。Staging 切换为分区视图。一个文件两侧都有变化时会显示两行，Index 表示暂存部分，两行统计和差异独立。可通过设置图标创建、重命名、删除和激活分组。新跟踪改动进入活动组，未跟踪文件单列。勾选后可批量移动，同路径两侧归属同一组。删除分组会将文件移回默认组。
- Filter 右侧的图标菜单切换视图。List 平铺，Tree 显示目录层级，Compact 合并单子目录链。图标按文件类型区分，文件名与状态码同色。加减号展开或折叠全部，搜索时临时展开。⌘ 和 Shift 点击多选。滑杆按钮控制增删行数显示。二进制和未跟踪文件没有数字统计。
- Branches 定位分支和标签并保留左栏。目标尚未加载时暂置于列表顶部。短哈希均为八位，History 列表仅显示短哈希，其他位置的哈希复制按钮复制完整对象 ID。点击 Commit 详情中的短哈希可展开或收起可选择的完整值。
- History 默认每次读取 200 条，最多保留三页，可在「性能」调整。Load newer 回看上一页，Latest 回到最新页。跳转时可临时固定目标提交。选中项及其变更单独保留，切换到其他仓库会释放会话。
- 一般历史按拓扑顺序绘制提交线。消息、作者和文件筛选可能省略中间提交，改用单个提交图标。筛选器分别支持搜索和多选分支、作者，组内取并集，组间取交集。筛选期间暂时收起 Diff，按 Esc 取消筛选编辑。消息搜索至少四位十六进制时也尝试定位哈希。
- 点击历史行打开 Commit 和首个可预览的变更。合并提交使用第一父提交。⌘ 点击、多选按钮或 Shift 连选可按提交分组查看各次修改。恰选两条时 Compare 从列表靠下的版本对比到靠上的版本，Separate 返回分组查看。
- 详情中的目录图标切换完整提交快照。按需读取文件正文，不执行 checkout。子模块显示对象 ID。快照一次读取文件目录，打开单个文件时再加载正文。
- 预览工具栏的时钟图标沿所选版本追溯文件历史，使用 Git --follow 追踪改名。文件历史暂时独立于全局筛选，点击文件名旁的关闭按钮恢复原条件。
- Diff 使用原生 DiffView，支持 Unified / Split、拖动分隔线、最大化和关闭。窄窗口从布局图标切换模式。选项菜单可调整单词或字符高亮、自动换行、语法、行号和字号，忽略空白或选择 3、10、30 行上下文。上述设置在本机跨仓库保存。Expand unchanged 临时展开当前文件，Collapse unchanged 恢复原上下文。可点击右侧概览条定位变化。
- 文本预览按 Git 返回内容限制为 2,097,152 个 UTF-16 代码单元、50,000 行，单行最多 32,768 个代码单元。大文件仍可查看小范围差异。全文展开超限时用 Collapse unchanged 恢复。⌘[ 和 ⌘] 跳转上一个和下一个差异块。普通二进制尽量展示大小，冲突文件进入独立解决面板。
- PNG、JPEG、GIF、WebP 支持静态比较和缩放。Fit 适应窗口，长边超过 1024 像素时使用缩略图。Actual size 和手动缩放按原图显示。输入限制 4 MiB 和 1200 万像素，动图仅预览首帧。空文件、权限变化、链接和子模块提供专门提示。
- 点击行号选择代码，或点击差异右上角的省略号选择该处增删。底部操作栏可复制、暂存、取消暂存或确认丢弃。+ 和 − 可单独选择新增或删除侧。历史版本保持只读。
- 对已跟踪的普通文本修改，收起完整上下文并关闭忽略空白后可从 Diff options → Select changes… 勾选差异块或单行。工作区可暂存或二次确认后丢弃，Index 可取消暂存。只提交选中行时，先暂存这些行，再仅勾选 Index 中的文件。包含末尾换行标记的块需要整块操作。写入前会重新读取并核对补丁，再运行 Git 应用检查。
- 侧栏与 History / Diff 分隔线可拖动。左栏宽度和历史高度比例在本机跨仓库共用，窗口变窄时自动限制宽度。
- 底栏常驻，点击查看正在运行的读取和写入任务。成功提示四秒后收起，错误可展开复制。Esc 关闭操作详情。
- ⌘R 或重新激活应用后刷新。Activity 保留最近 60 条命令类型、耗时和退出码，错误详情可复制。关闭主窗口或切换工作树会取消读取任务。Dock 重开恢复最近仓库。
- 最近仓库、工作树分组及草稿使用 NSH Storage，独立于旧客户端。Git 使用环境 PATH 中的 git，按参数数组传递 -C，关闭可选锁、fsmonitor、外部 diff 和 textconv。请只打开可信本地仓库。

## 储藏与还原

- Changes 顶部文件夹图标打开 Stash actions。Stash tracked changes 储藏整个工作树的已跟踪修改，包含已暂存项，与文件勾选和 Changelist 无关。未跟踪文件和忽略文件保留原位。
- Manage stashes 打开完整列表。可输入名称，选择 Include untracked，按已暂存、未暂存和未跟踪分组查看文件及差异。Apply 保留储藏，Pop 成功后移除，Drop 确认后删除指定条目。Auto stash by default 设置后续操作的默认值。
- 快捷菜单 Pop stash 仅还原最近一条，菜单显示其说明。需要没有待处理 Git 操作、未解决冲突或已跟踪修改。还原尝试保留原先的暂存状态，成功后才移除对应储藏。
- 切换、新建并切换、跟踪、分离检出、Cherry-pick、Merge、Rebase、Pull、Pull with rebase、修改提交信息、Squash 和交互变基均提供 Auto stash，默认关闭。
- 自动还原发生冲突时请先检查当前分支、冲突文件和储藏。主操作可能已完成，不要直接重复执行。操作暂停且 GitUI 已单独储藏时，完成或中止操作后可通过 Review stash 检查自动储藏，重新打开仓库仍可查看。若还原已部分生效，先核对文件，避免重复应用。
- Gallery 的 Merge Preview 是固定样例，不会读写仓库。实现边界和后续规划见[冲突解决设计](CONFLICT_DESIGN.md)。

## 工作区与提交

- 点击文件预览差异，勾选框决定提交和文件菜单的操作范围。目录和分组支持半选，筛选时只批量勾选匹配项。底部显示勾选行数，切换分组后仍需核对勾选范围。
- 省略号菜单可暂存、取消暂存、将未跟踪文件的精确路径加入根目录 .gitignore，或二次确认后丢弃已跟踪文件的未暂存改动。忽略规则写在文件开头，后面的反向规则仍有优先权。
- 多行草稿按工作树和活动组隔离。时钟菜单复用最近 20 条提交消息。⌘Enter 提交。完整勾选 Staged 且未勾选其他行时直接提交索引，其他情况按路径提交工作树版本。同一路径两侧均有变动时，需同时勾选两侧或单独提交完整暂存区。
- Amend 载入当前 HEAD 消息，取消时恢复原草稿。可不勾选文件只修订消息。No-verify 默认关闭，开启时传递 --no-verify，成功后重置。遇到冲突请先解决。
- 提交主按钮右侧下拉菜单中的 Commit & Push 仅适用于有上游的普通提交，不自动强推。推送失败会保留成功的本地提交。可以在底栏取消推送，取消后请核对远端是否已经收到更新。写入期间禁止重复操作及仓库切换，请等待 Git 完成。失败详情可通过底部提示或 Activity 查看。

## 分支与同步

- 顶部点击分支名可搜索本地和远程分支，显示当前分支和 Git 提供的上游跟踪状态。选择本地分支切换，选择远程分支创建本地跟踪分支，可修改本地名称。New branch 从当前 HEAD 创建并切换。不会强制覆盖工作区或已存在的分支。
- 顶部分支列表的省略号和右键、Branches 侧栏的右键提供分支菜单。支持从所选引用创建分支、重命名本地分支、用 git branch -d 删除非当前本地分支。左键点击侧栏仍然只定位历史。
- History 右键可从提交建分支或检出 Detached HEAD。也可将所选提交、分支或标签合并到当前分支，或把当前分支变基到该版本。变基会改写当前分支的提交历史。
- 工具栏双向箭头打开 Sync。支持指定远程 Fetch、Fetch all，以及确认后 Fetch & prune。普通抓取不清理过期引用。Prune 依据远程的 fetch refspec 工作，使用自定义映射时先核对范围。
- Pull 使用当前上游和合并策略，Pull with rebase 重放本地提交。拉取、合并和变基均可选 Auto stash。
- 未配置上游时选择 Publish to 发布同名分支并设置上游。已配置时 Push 仅推送当前分支到指定目标。Force push with lease 要求输入远程分支名，使用确认时本地远程跟踪引用的完整对象 ID 作为显式租约。若远端已变化，先 Fetch 并核对历史。应用不会自动降级为无条件强推。
- Changes 的 Conflicts 分组优先显示。Review conflicts 打开第一个冲突，也可以点击文件逐个审阅。Accept Yours 或 Accept Theirs 会在确认后覆盖整个文件并暂存，选择 Deleted 会删除文件。变基时左侧是当前基线，右侧是正在重放的提交。
- Resolve blocks 可逐块选择 Take Left、Take Right 或 Take Both（左后右）。用上下箭头导航，Reset block 清除本块选择，Full result 查看全文。全部选好后 Apply result → Confirm result 写入并暂存。中栏可以手动编辑。全部解决后可以修改全文。刷新、换文件或关闭 Diff 后，重新进入 Resolve blocks 可恢复相同文件版本的会话草稿。关闭仓库后草稿释放。
- 需要手动编辑时，在外部编辑后 Refresh，再点 Mark resolved 确认暂存。解决全部冲突后 Continue 沿用 Git 默认提交信息。Abort 会丢弃本次解决编辑。变基与 Cherry-pick 还可 Skip。恢复栏未覆盖交互式变基的所有暂停状态。详见[冲突解决设计](CONFLICT_DESIGN.md)。
- 写入前复查 HEAD 和目标，执行期间保留进度和写入锁。网络操作超时为 120 秒，身份验证使用启动环境中 Git 的现有凭据和 SSH 配置。若取消或超时，请核对远端实际状态后再操作。

## 历史操作

- 在 History 右键选择 Cherry-pick，单条应用或按祖先优先顺序应用多选提交。合并提交需单独选择主线父提交。冲突后可手动编辑文件并标记解决、继续、中止或跳过当前提交。
- Edit commit message 允许修改当前本地分支线性历史中的消息，包括根提交。连续多选后，右键 Squash 合并提交并编辑最终消息。若选区有缺口、不是第一父链，或改写范围含合并节点，应用会停止，避免丢失其他提交。
- Interactive rebase 从右键所选提交开始，按从旧到新显示到当前 HEAD 的重放顺序。箭头调整顺序，pick 保留、squash 合并消息、fixup 仅保留上一条消息、drop 移除提交。不能全部移除。执行前请核对分支、提交范围与动作，改写已发布历史会改变提交 ID。
- 以上操作要求已检出本地分支。存在已跟踪修改时，先提交或勾选 Auto stash。改写通过 Git 交互变基实现，消息和操作清单通过标准输入写入 Git 对象，编辑器只接收完整对象 ID。未引用的临时对象由 Git 日常清理机制回收。
- 直接改写成功后可在新 HEAD 右键 Undo last rewrite。本次会话仅保留最近一个撤销点，分支或 HEAD 改变后失效，撤回前重新检查工作树，使用 reset --keep 恢复。远端保持不变。冲突后分步继续完成的操作请结合 reflog 核对。

## 组件和验证

[桌面组件设计与验收](DESIGN.md) · [Diff 设计与验证](DIFF_DESIGN.md)

⌘⇧D 打开独立 Gallery。交互使用 nsh-ui-sdk 0.16.0，版本由 nsh.lock 固定。nsh-icon-lucide 0.2.5 的原生模块要求 Cargo，从其 tsx/index.ts 选取 Lucide 1.43.0 SVG 常量，通过 NSH Image 绘制。图标和许可位于 src/ui。

在本目录运行以下命令。原生测试需要登录图形桌面，集成测试只在临时目录创建仓库。Preview.tsx 保留旧原型用于组件和窗口回归，正式入口 App.tsx 由 integration.py 直接驱动。

```sh
sh verify.sh
sh verify.sh --target macos
python3 integration.py
python3 integration.py --history
python3 integration.py --write
python3 branches.py
python3 rewrite.py
python3 conflicts.py
python3 merge_blocks.py
python3 stash.py
python3 stash_manager.py
python3 editor.py
python3 media.py
python3 diff_stress.py
# 大仓库和关窗释放专项验证
python3 large.py 1000000 50000
python3 memory.py
python3 memory.py --images
python3 memory.py --cycles 30
python3 integration.py --stress
../../tools/shots.sh
nsh package --target macos --sign - -o .nsh/package
```

无头验证包含旧原型 10 次关窗重开。原生集成检查工作区、暂存区、历史、跨页搜索、切换和 Index 不变。写入模式只操作临时工作树与本地裸仓库，验证勾选提交、拒绝钩子、修订、推送和文件菜单。branches.py 使用临时工作树和本地裸仓库，限制为 file 协议，覆盖分支切换、同步、过期租约、冲突中止与继续。压力模式额外切换提交 100 次和仓库 20 次，输出 NSH 性能采样。截图在 files.local/shots。打包使用本地签名。

large.py 在临时仓库检查历史搜索与快照末尾的文件读取。memory.py 在独立应用副本中记录十次关窗重开时的会话数、历史记录数和进程常驻内存。关窗释放仓库会话，保留 Dock 时原生进程仍占用内存。
