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

当前进度：Welcome 由 `tsx/pages/welcome/Welcome.tsx` 持有页面呈现，窄绑定位于 `src/native/app.rs`；操作日志由 `tsx/pages/git-log/GitLog.tsx` 呈现，`src/app/git_log.rs` 继续负责脱敏、日期文件与搜索结果。工作区标题栏由 `tsx/workspace/Titlebar.tsx` 呈现，`src/native/app.rs` 提供标签、分支分组、语言与窗口按钮留白快照，并按稳定 tab ID 接收切换、关闭、排序、分支检出、远端跟踪分支表单和历史定位动作；标签右键菜单仍调用原来的剪贴板与 Finder 操作。主工具栏由 `tsx/workspace/Toolbar.tsx` 呈现，按钮通过窄 API 调用现有 Rust Search、Sync、Refs 命令。仓库状态横幅、进行中操作横幅与底部状态栏分别由 `tsx/workspace/WorkspaceBanners.tsx` 和 `StatusBar.tsx` 呈现；Rust 快照按活动 tab ID 提供状态及本地化动作，命令仍进入原有会话、Settings、Sync、Commit、Merge 与 Search 用例。页面子树挂在中心内容槽，GitLog 不遮挡标题栏、工具栏与状态栏；Welcome 通过固定层覆盖启动窗口。AskPass 的独立 NSH 窗口由 `tsx/pages/auth/AskPass.tsx` 呈现，Rust 继续负责提示队列、IPC 与 helper 回答。Agent 计划与权限面板由 `tsx/pages/agent/AgentPanel.tsx` 呈现；快照提供本地化步骤、权限和审计数据，TSX 动作仍调用现有 `AgentCommands`。组件画廊由 `tsx/pages/dev/ComponentGallery.tsx` 呈现，独立窗口声明位于 `App.tsx`；Rust 继续提供 ⌘⇧D 开关及原生菜单所需窗口引用。Settings 窗口继续由 Rust 管理独立窗口属性、分区导航、快捷键捕获和录制生命周期；General、Git、Credentials、Shortcuts、About 与 Agent 区块的表单呈现分别由 `tsx/pages/settings/General.tsx`、`Git.tsx`、`Credentials.tsx`、`Shortcuts.tsx`、`About.tsx` 和 `Agent.tsx` 接管。快照只暴露显示值与本地化文案，白名单动作调用既有 SettingsCommands 和 diff 设置用例；Git 路径选择、扫描目录选择仍由 Rust 打开原生文件面板。Credentials 的扫描目录、工具偏好、代理和网络设置沿用原持久化；SSH 公钥复制仍由 Rust 重新校验文件和路径。Agent 的 provider/model 白名单和数值范围在 Rust 命令入口校验；App key 仅留在进程内 signal，从未写入设置文件。快捷键录制和冲突检测仍由 Rust 窗口 handler 与注册表处理；恢复默认复用 Rust 确认弹层。About 链接仅允许既有目标。工作区三栏、引用侧栏、提交检查器、各模式、Refs、History、Changes、Commit、Merge、Sync 与 Command Palette 的页面入口仍待迁移。

Settings 窗口继续由 Rust 管理独立窗口属性、分区导航、快捷键捕获和录制生命周期；General、Git、Credentials、Shortcuts、About 与 Agent 分区分别由 `tsx/pages/settings/General.tsx`、`Git.tsx`、`Credentials.tsx`、`Shortcuts.tsx`、`About.tsx` 和 `Agent.tsx` 呈现。快照只暴露页面显示值与本地化文案，白名单动作通过 `AppApi` 调用既有 `SettingsCommands` 和 diff 设置用例。Git 路径选择与扫描目录选择仍由 Rust 打开原生文件面板；扫描目录、工具偏好、代理和网络设置沿用原有持久化，SSH 公钥复制仍由 Rust 重新校验路径和文件后写入剪贴板。Agent provider/model 白名单和数值范围由 Rust 入口校验，App key 只放在进程内状态。Shortcuts 按键识别、取消、冲突检测和持久化仍由 Rust 窗口 handler 与快捷键注册表处理；恢复默认复用 Rust 确认弹层。About 的版本、架构、本地化文案与链接由 Rust 快照提供，打开浏览器的动作限定为既有项目目标。

工作区中心列的空状态、仓库加载状态和可恢复错误页由 `tsx/workspace/WorkspaceStatus.tsx` 呈现；Rust `AppApi` 提供当前状态快照，重试与返回 Welcome 调用原有 History 和 Session 命令。三栏尺寸、侧栏和检查器可见性、各模式主体仍留在 `src/app/workspace.rs`，将在相应页面接入时继续迁移。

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
