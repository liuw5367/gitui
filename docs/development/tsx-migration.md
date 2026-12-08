# NSH TSX 迁移约定

本客户端把页面布局与交互逐步迁入 NSH TSX，同时保留 Rust 的 Git、持久化、平台窗口、系统菜单和原生编辑／预览能力。TSX 页面仍运行在 NSH 原生组件树中，不使用 HTML、DOM 或 WebView。

## 目录与所有权

- `apps/client/App.tsx` 声明 NSH 窗口并挂载 `AppContent`；入口不直接创建 Git 命令或访问持久化。
- `apps/client/tsx/pages/<page>/` 放页面；同一功能内可按内容、表单和详情拆分子组件。
- `apps/client/tsx/ui/` 放跨页面复用的 TSX 视觉组件；基础焦点、键盘和无障碍行为优先交给 NSH 原生控件。
- `apps/client/tsx/design/` 只保留从 `theme.json` 映射来的颜色名和 `design/metrics.rs` 刻度。组件不得添加独立的十六进制颜色或字号字面量。
- `apps/client/src/native/<feature>.rs` 提供页面所需的有限快照与动作。Git 参数校验、确认流程、失败映射和数据写入继续调用原有 feature commands。
- `apps/client/src/features/` 在迁移期间保留状态与用例。页面退出生产挂载并确认没有调用方后，才删除旧 view 和专用于旧 view 的包装。
- Rust 组件属性生成的 TSX 名称使用 lower camel case；以 `.nsh/types/app/native.d.ts` 的生成声明为准，例如 `right_panel` 在 TSX 中写作 `rightPanel`。

## TSX 与 Rust 的交互

每个绑定按功能定义展示字段和稳定动作名，不向 TSX 暴露可绕过业务确认的通用 Git 命令。快照以 JSON 传递，并在对应页面中声明 TypeScript 结构；动作保留原有命令入口。输入即时反馈留在 TSX 本地信号中，提交给 Rust 后再由快照同步；异步列表应保持行身份、选中项与滚动位置。

NSH TSX 使用 `signal`、`effect`、`Each`、`If` 等 NSH 接口，不引入 React 或 React DOM 运行时。列表与表单按当前 NSH 声明描述符编写，不假设浏览器事件、CSS 布局或 DOM 生命周期。

## 页面迁移顺序

迁移按本地总计划的四阶段执行：混合入口与窗口契约、AskPass／打包、Welcome 与共享组件、其余可达页面与最终回归。最后阶段按工作区及跨页面组件、Settings、Refs、Search、History、Changes、Commit、Merge、Sync、Agent、Git Log 和认证提示分批接入。原生窗口、系统菜单、文件面板、DiffView、文件预览及编辑表面按页面文档保留为平台组件。

原迁移交付范围（生产挂载的后续变更见「布局与功能回归」）：Welcome 由 `tsx/pages/welcome/Welcome.tsx` 持有页面呈现，窄绑定在 `src/native/app.rs`；操作日志由 `tsx/pages/git-log/GitLog.tsx` 呈现，Rust 继续负责脱敏、日期文件与搜索结果。工作区标题栏、工具栏、横幅、状态栏和中心列空／加载／错误状态分别由 `tsx/workspace/Titlebar.tsx`、`Toolbar.tsx`、`WorkspaceBanners.tsx`、`StatusBar.tsx` 与 `WorkspaceStatus.tsx` 呈现，现由 `Workspace.tsx` 组合路由并调用现有 Rust 用例。AskPass 的独立 NSH 窗口由 `tsx/pages/auth/AskPass.tsx` 呈现；Agent 计划与权限面板由 `tsx/pages/agent/AgentPanel.tsx` 呈现；组件画廊由 `tsx/pages/dev/ComponentGallery.tsx` 呈现并在 `App.tsx` 声明独立窗口。Settings 的六个区块由各自 TSX 文件呈现，Rust 继续管理设置窗口、快捷键捕获、系统文件面板和所有写入校验。Refs 侧栏和主区引用列表由 TSX 呈现；分支删除、标签删除和推送标签确认由 `tsx/pages/refs/RefDialogs.tsx` 呈现，快照/动作经 `src/native/refs_dialogs.rs` 进入既有命令。Reflog 列表、检查器和文件差异工具栏分别由 `tsx/pages/history/Reflog.tsx`、`ReflogInspector.tsx` 与 `ReflogDiff.tsx` 呈现，媒体预览保留原生 DiffView。命令面板和九种主窗口 Search 表单分别由 `tsx/pages/search/CommandPalette.tsx`、`CommandForm.tsx` 呈现；Rust 继续提供候选、表单校验、命令执行和文件面板。Changes/Refs 右栏中的提交说明、提交选项、外部编辑器入口及提交反馈由 `tsx/pages/commit/CommitPanel.tsx` 呈现；Hook 完整日志、提交说明改写和交互式 rebase todo 对话框由根级 `tsx/pages/commit/CommitDialogs.tsx` 呈现，窄快照与白名单动作位于 `src/native/commit.rs`。

Changes 右栏的变更清单由 `tsx/pages/changes/Changelists.tsx` 呈现，包含冲突行、清单分组、文件树／平铺、过滤、暂存状态、文件菜单、拖放移动、清单管理与重命名；Rust `src/native/changes.rs` 提供本地化快照和受限动作，继续调用原 Changes 与 Merge 用例。选中文件后的补丁页由 `tsx/pages/changes/FileDiff.tsx` 呈现标题、差异选项、导航与 hunk 操作；忽略空白、暂存、取消暂存、丢弃和 blame 仍经 `ChangesCommands`。NSH `DiffView` 显示普通文本补丁；`NativeChangesSurface` 在 TSX 工作区里承载 macOS 投影文本编辑器及原生媒体预览。`CommitPanel.tsx` 持有完整右栏布局，清单在上、提交表单在下。Fetch、Pull、Push 的同步面板由 `tsx/pages/sync/SyncDialog.tsx` 呈现，Rust `src/native/sync.rs` 提供远端、分支、选项、任务和结果快照；操作仍调用 `SyncCommands`，同步摘要继续由 Rust 计算，TSX 只负责表单、进度、日志和关闭后继续运行的提示。`tsx/pages/history/Blame.tsx` 接管中栏 Blame / Diff 和差异工具栏，`BlameHistoryPanel.tsx` 接管右侧文件历史；`BlameSource` 保留 AppKit 语法着色与 blame ruler，普通差异正文使用 NSH `DiffView`。提交列表与右侧检查器由 `tsx/pages/history/History.tsx`、`CommitGraph.tsx`、`CommitInspector.tsx` 呈现，`src/native/history.rs` 只暴露虚拟化行窗口、检查器数据和白名单动作；筛选、提交选择、比较、恢复菜单和文件动作仍调用现有 History 用例。方向键导航、扩选、快速搜索焦点及筛选后的滚动请求由 Rust 状态与 TSX `DataTable` 协同处理。

完整工作区由 `tsx/workspace/Workspace.tsx` 接管，`App.tsx` 通过 `AppContent` 挂载；左侧引用栏、中心页面和右侧检查器按 mode 与面板状态组合，`tsx/ui/Split.tsx` 保存可调分栏尺寸。Rust `src/app/workspace.rs` 在 TSX host 下安装 History 检查器需求、不可见数据释放、Reflog 清理、Changes 已保存编辑器恢复与 History 快照预览失效等生命周期效果，不再绘制三栏布局或页面路由。History 和 Reflog 的差异页分别由 `HistoryDiff.tsx`、`ReflogDiff.tsx` 呈现，共用 `ReadOnlyDiff.tsx` 的标题、文件导航、布局、折叠、换行、空白与 hunk 控件；普通文本补丁使用 NSH `DiffView`。两个页面的媒体文件仍通过 `NativeHistoryPreviewSurface`、`NativeReflogPreviewSurface` 调用原生 DiffView 预览。`AppContent` 安装当前窗口 API，由 `NativeChangesSurface` 与 History/Reflog 原生预览组件承载专用原生界面；TSX 不接触文件系统或 Git 参数。Repository Manager 命令复用 Welcome 模态入口，不存在单独待迁移页面。所有可达主窗口页面与对话框已接入 TSX；原生例外为平台窗口、系统面板、投影编辑/Blame/冲突控件、DiffView 和文件预览。
Merge 冲突面板由 `tsx/pages/merge/Merge.tsx` 呈现；`ConflictFiles.tsx` 管理文件树／列表，`ConflictBlocks.tsx` 导航并处理单个冲突块。`src/native/merge.rs` 只暴露冲突双方文本、结果草稿、当前操作与文件状态，以及关闭、切换、编辑、采纳、标记、继续和放弃等受限动作；`MergeCommands` 与 `merge/ops.rs` 继续负责来源校验、冲突阶段读取、写回和操作确认。三方源码和结果继续使用 NSH 原生 `Editor`，并同步列滚动；整个冲突面板及外层布局由 TSX 组成。内嵌 Changes 文本编辑仍保留 macOS 投影文本表面。

Settings 窗口继续由 Rust 管理独立窗口属性、分区导航、快捷键捕获和录制生命周期；General、Git、Credentials、Shortcuts、About 与 Agent 分区分别由 `tsx/pages/settings/General.tsx`、`Git.tsx`、`Credentials.tsx`、`Shortcuts.tsx`、`About.tsx` 和 `Agent.tsx` 呈现。快照只暴露页面显示值与本地化文案，白名单动作通过 `AppApi` 调用既有 `SettingsCommands` 和 diff 设置用例。Git 路径选择与扫描目录选择仍由 Rust 打开原生文件面板；扫描目录、工具偏好、代理和网络设置沿用原有持久化，SSH 公钥复制仍由 Rust 重新校验路径和文件后写入剪贴板。Agent provider/model 白名单和数值范围由 Rust 入口校验，App key 只放在进程内状态。Shortcuts 按键识别、取消、冲突检测和持久化仍由 Rust 窗口 handler 与快捷键注册表处理；恢复默认复用 Rust 确认弹层。About 的版本、架构、本地化文案与链接由 Rust 快照提供，打开浏览器的动作限定为既有项目目标。

工作区中心列的空状态、仓库加载状态和可恢复错误页由 `tsx/workspace/WorkspaceStatus.tsx` 呈现；Rust `AppApi` 提供当前状态快照，重试与返回 Welcome 调用原有 History 和 Session 命令。三栏尺寸、侧栏和检查器可见性、各模式主体均由 `Workspace.tsx` 组合；Rust 工作区文件只保留状态生命周期与平台原生预览挂载。

Refs 左侧六组引用树由 `tsx/pages/refs/RefsSidebar.tsx` 呈现；`src/native/refs_sidebar.rs` 为 `AppApi` 提供分支、远端、标签、贮藏、子模块和工作树快照，并将折叠和行菜单动作转交既有 Refs／Search 用例。中心 Refs 主区由 `tsx/pages/refs/RefsManager.tsx` 呈现五类引用列表、创建入口和 Refs/Reflog 页签；`src/native/refs_manager.rs` 复用引用快照并分发列表动作。分支删除、标签删除和推送标签确认由 `tsx/pages/refs/RefDialogs.tsx` 呈现；标签确认时仍通过 Rust 读取当前本地 tag OID，并将目标与已选远端交回既有删除命令。Reflog 中栏列表由 `tsx/pages/history/Reflog.tsx` 呈现；`src/native/reflog.rs` 提供分页数据、筛选与恢复动作，行选择、撤销和菜单操作校验仓库及 Reflog 行身份。右侧检查器由 `tsx/pages/history/ReflogInspector.tsx` 呈现文件树/列表和提交信息，Git 详情读取、文件差异选择与 Finder／编辑器／文件历史动作仍进入 Rust 用例；`ReflogDiff.tsx` 接管差异工具栏和文本补丁，媒体预览由 `NativeReflogPreviewSurface` 保留原生控件。Repository Manager 命令复用 `Welcome.tsx` 模态入口。

操作日志以 `GITUI_MODE=git-log` 在 headless host 中核对 TSX 路由；默认启动测试核对 Welcome；`GITUI_MODE=agent` 加真实 fixture 仓库核对 Agent 右侧面板。操作日志的交互细节与数据目录仍以[客户端 README](../../apps/client/README.md)为准。

每个阶段的逐文件去向与验收点记录在 `plans.local/2026-12-04-gitui-tsx-migration.md` 及相邻子计划中；这些本地计划用于实施账本，不进入发布包。

## 检查

```sh
(cd apps/client && nsh check)
(cd apps/client && nsh test)
tools/check-ui.sh
python3 tools/design/tokens.py
```

Rust 代码改动还要运行 `cargo fmt --all`；纯文档改动不启动应用。`nsh check` 中 TS 类型检查依赖 NSH 工具链提供的 TypeScript 检查器，工具无法下载时，应记录网络错误并继续可运行的本地构建与规则检查，不能将其记为类型检查通过。

## 布局与功能回归

工作区的标题栏、工具栏和分栏独立于中心页与检查器路由挂载，打开另一份差异时只替换当前差异页。History 右侧复用 Rust 检查器，保留提交详情、版本文件树和文件命令。版本文件预览覆盖中栏，关闭后回到原页面。主窗口、分栏、History 列表与其他 TSX 页面仍由 `App.tsx` 和 `Workspace.tsx` 组装。

主窗口的同步弹层和冲突编辑器使用已有 Rust 原生视图。同步弹层保留关闭后继续运行、任务结果和完整输出。冲突编辑器沿用原有三列分栏、结果缓冲区、冲突块操作与平台滚动同步。两者继续使用与 TSX 工作区相同的用例和状态。
