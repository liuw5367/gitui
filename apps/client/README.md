# 客户端

`apps/client` 是应用层：一个 Rust crate（包名 `nsh-app`）由 NSH 作为原生扩展供 `App.tsx` 使用，当前接入 macOS 的 AppKit 宿主。TSX 页面、应用状态、语言资源与打包脚本都在这里；Git 行为在 `crates/git`，持久化在 `crates/store`。

## 运行

```sh
cd apps/client
scripts/run-macos.sh
```

脚本先构建 `gitui-askpass` helper，再设置 `GITUI_ASKPASS_PATH` 并由 `nsh run` 启动 AppKit 开发宿主；NSH 的命令与文档见 [nsh.dev 文档](https://nsh.dev/llms.txt)。需要隔离应用数据时用 `APP_HOME`：

```sh
APP_HOME=/tmp/app-home scripts/run-macos.sh
```

排查 History、Blame 与 Diff 的加载链路时，可打开分段诊断日志：

```sh
RUST_LOG=gitui::history=debug,gitui::diff=debug,nsh_base=debug scripts/run-macos.sh
```

日志记录读取阶段、结果数量、补丁字节数、hunk 数与耗时；不记录仓库路径、提交说明或补丁正文。

- 应用数据目录默认是 `~/.config/gitui`，由 `src/brand.rs` 的 `STORAGE_DIR` 决定；`APP_HOME` 可以直接覆盖。解析规则见 [store README](../../crates/store/README.md)。
- 窗口初始内容区 1392×852，与设计板的内容区一致；最小尺寸为 1100×700。
- NSH 0.8 下，客户端通过 `window().id("main")` 声明主窗口，并保存 `current_window()` 供菜单与会话操作使用。主窗口隐藏后，由 Dock 重开事件恢复显示。
- 启动行为由设置的 `Launch behavior` 决定：恢复上次会话时按保存顺序显示主窗口标签，活动仓库在后台优先加载，其它仓库首次激活时再加载；此时不打开 Welcome。切换标签后释放非活动仓库的可重读数据，切回时恢复筛选及选中提交。主窗口重新聚焦时，应用在后台校验当前仓库的 Changes、HEAD、refs、History、操作与可见 diff；结果未变时不写回仓库状态。没有标签页时主窗口默认显示 Welcome 卡片，标题栏显示应用名称，卡片外侧绘制带同色节点的浅色分支线。即使设置为恢复会话，空会话也会显示 Welcome。`Show Welcome` 跳过会话恢复并打开该模态层。主窗口 `+`、Help > Welcome 与 Repository Manager 都打开模态层；关闭最后一个标签会清空会话并回到 Welcome。已有仓库时可用 Escape、遮罩或关闭按钮关闭；无仓库时可按 ⌘W 关闭主窗口。关闭主窗口会释放可重读数据，并保存当前标签顺序和活动仓库，供下次打开恢复；应用退出也会保存会话。
- 主窗口默认进入 Changes，中栏显示变更列表、右栏显示 Commit，左侧引用栏也默认打开。左右栏与弹性中栏都可拖拽调整宽度；工具栏按钮可分别隐藏或恢复左右栏，宽度保留到当前窗口关闭。仓库标签的右键菜单可复制仓库路径、在 Finder 中显示目录，以及关闭当前、左侧、右侧或全部标签。Settings 是独立普通窗口，支持系统最小化、缩放和关闭；Welcome、主窗口和 macOS 应用菜单（⌘,）均可打开 Settings，重复调用会聚焦已有设置窗口。File 菜单可重开最近仓库、清除打开历史、关闭焦点窗口或以 ⌥⌘W 关闭全部窗口；关闭主窗口会保存会话并留在 Dock，重开时依照当前恢复会话设置选择工作区或 Welcome 模态层。View 菜单可切换引用侧栏、检查器并进入全屏；Window 菜单可切换标签、聚焦 Settings、主工作区和关联工作树窗口，也可将所有原生窗口移至前台；Welcome 模态层不作为独立窗口列出。Help 菜单直接打开快捷键设置或 Welcome。⌘W 在 Settings 与关联工作树窗口关闭当前窗口，在主窗口关闭活动仓库标签页。
- Worktrees 侧栏的 `Open in New Window` 为关联工作树打开独立单仓库窗口，不显示仓库标签栏或加号；重复打开同一路径会聚焦已有工作树窗口，关闭辅助窗口不会改动主窗口会话。
- 打包用 `scripts/release-macos.sh`：脚本构建 `gitui-askpass`、调用 `nsh package --target macos` 并将 helper 安装到 `Contents/Helpers`；支持 `APP_ARCH=arm64|x86_64|universal`。交叉架构或 universal 构建前需用 `rustup target add aarch64-apple-darwin x86_64-apple-darwin` 安装 Rust targets。设置 `APP_SIGN_IDENTITY` 与 `APP_NOTARY_PROFILE` 后继续 Developer ID 签名、公证与 stapling；未设置签名身份时 ad-hoc 签名整个应用包。
- macOS 应用图标由 `nsh.json` 的 `icon` 指向 [icon.png](assets/icon.png)，欢迎页和设置页也使用同一素材。源图为 1024 × 1024 的 PNG，圆角底板外保留透明边距。NSH 打包时将其转换为 `Contents/Resources/AppIcon.icns`。

## 结构

| 路径 | 内容 |
|---|---|
| `src/lib.rs` | 根组件：模块声明、`App` 转发与根导出（引导见 `src/app/bootstrap.rs`） |
| `src/askpass.rs` | 每操作的 AskPass socket、helper 路径解析、提示队列和 TSX 窗口动作桥接 |
| `src/bin/gitui-askpass.rs` | 独立 Git/OpenSSH AskPass helper 入口 |
| `src/main.rs` | 原生后端入口；指定窗口标题、初始尺寸与平台分支 |
| `src/brand.rs` | 产品名、版本、构建号与存储目录名 |
| `src/design/` | 颜色 token（`mod.rs`）、几何与原生刻度（`metrics.rs`）、图标 sprite（`icons.rs`） |
| `src/shell/` | 迁移期间供原生 Rust 宿主使用的标题栏、工具栏、状态横幅与状态栏实现；TSX 宿主已改用对应的 `tsx/workspace/` 组件 |
| `tsx/workspace/` | TSX 工作区组合根与壳组件：`Workspace.tsx` 接管三栏尺寸和 mode 路由；`Titlebar.tsx` 呈现仓库标签、分支选择和语言切换，`Toolbar.tsx` 呈现主工具栏，`WorkspaceBanners.tsx` 与 `StatusBar.tsx` 呈现状态提示；按钮通过窄 API 调用 Rust 会话与功能命令 |
| `tsx/pages/` | TSX 页面覆盖 Welcome、Git Log、AskPass、Agent、Settings、Refs、Search、Reflog、Blame、Changes、提交及 History；Repo Manager 入口复用 Welcome。History 检查器、版本文件预览、Changes 投影编辑器和各 Diff 的媒体预览复用原生视图。同步和冲突编辑由原生弹层承载 |
| `src/features/` | 功能切片：`state`（信号集合）、`commands`（用例）、`view`（渲染）与 `ops`（对 `Tab` 的写操作）；欢迎、历史、变更、提交、引用、同步、冲突、恢复、Agent、设置与搜索各一目录 |
| `src/features/settings/ssh.rs` | 本地 `~/.ssh` 公钥扫描与读取 |
| `src/features/settings/ssh_commands.rs` | 复制公钥与本地化错误提示 |
| `src/shared/` | 跨功能件：diff 视图与显示开关（`diff.rs`）、平台查询（`os.rs`） |
| `src/ui/` | 应用自有的组件层：按钮、输入、选择、表格、树、分段、菜单、弹层与反馈 |
| `src/app/` | 应用组装层：引导（`bootstrap.rs`）、Rust 工作区状态生命周期与原生预览挂载（`workspace.rs`）、菜单（`menu.rs`）、快捷键（`hotkeys.rs`）、窗口与会话持久化（`windows.rs`）、标签页壳（`session.rs`）、句柄集合（`handles.rs`）与跨功能写操作（`ops.rs`） |
| `src/i18n.rs` | 读取 `locales/*.json`，按当前语言取文案 |
| `src/shortcuts.rs` | 快捷键注册表：默认值、改键与显示 |
| `src/filters.rs` | 历史筛选条件到 `git log` 参数的转换 |
| `src/dates.rs` | 日期显示格式；持久化在 `store::Settings` |
| `src/interactions.rs` | 确认框、剪贴板、外部打开与状态栏提示 |
| `src/widgets.rs` | 尚未迁入 `ui` 的 3 处尺寸自由图标 |
| `locales/` | `en.json` 与 `zh-Hans.json`；两边的键集合一致 |
| `theme.json` | light/dark 颜色 token，与设计 CSS 的颜色变量同值；`accent`、`desk1`、`desk2` 三处语义不同，测试单独排除 |

## ui 层与界面规则

页面与 `workspace` 以 NSH 原生组件为基础；键盘、焦点与无障碍行为由组件提供，TSX 组件和仍在迁移的 `src/ui` 统一尺寸、颜色与必要外观，优先保留平台原生样式。TSX 入口为 `App.tsx`，Rust 原生组件通过 `app/native` 注册并生成编辑器类型；Rust 组件属性在 TSX 描述中使用 lower camel case，例如 `right_panel` 对应 `rightPanel`。规则如下：

- 字号取 `src/ui/mod.rs` 的刻度常量，颜色取 `src/design`；`src/ui` 内不写字号字面量与十六进制颜色。
- 输入框获得焦点时显示 2pt `focus` 主题 outline，颜色由 `ui::focus_color()` 提供；页面不单独覆盖。
- Rust 已迁移页面文件登记在 `tools/ui-migrated.txt`，不得直接引用 `nsh_base`、不得给裸 `view()` 挂 `.on_press`、不得自带色板或字体族。TSX 页面使用 `nsh` 和 `nsh/base` 的 NSH 原生组件，不操作 DOM、不引入 HTML/WebView 界面；颜色与尺寸遵循同一设计 token。
- `tools/check-ui.sh` 与 `src/ui` 的守卫测试检查同一组约束，两者都通过才算满足。

应用自绘表单、改写提交说明、合并提交、Hook 日志、凭据和设置确认共用 `ui::dialog` 面板；同步窗口保留分段和输出结构，对齐同一标题栏与底栏。表单输入均提供本地化 placeholder，可选字段不保留空白占位，文本编辑保持输入框身份。样式契约见[组件层](../../docs/design/UI-KIT.md)，各表单行为见[菜单和对话框](../../docs/pages/menus.md)。

页面开发流程、响应式契约与完成门槛见 [docs/development/page-development.md](../../docs/development/page-development.md)。

History 默认中心区域展示所有分支与 tag 可达的提交、stash 列表中的每个提交，并按父提交绘制 branch graph；引用侧栏的分支、远端分支、tag、stash 叶行按完整 ref 或 stash OID 定位并滚动到目标提交。当前提交显示橙色 HEAD 徽标，分支徽标按名称稳定分配颜色，列表只在直接指向该提交的分支节点显示徽标。History 列表占满中栏剩余高度，由虚拟表格滚动。列表与图布局共享默认历史数据，过滤需要补充祖先时仅额外保留图连接所需的 SHA 和父提交。顶部的 Branch 与 Author 下拉菜单支持多选并显示已选数量；列表可滚动且行间有留白，Reset 清空对应筛选并立即关闭生效，Apply 在后台加载变化的条件，关闭或 Esc 不应用。Branch 左侧的紧凑快速搜索实时匹配提交说明、作者、短 SHA 与 ref，独立于筛选草稿，非空时可从输入框内清空。日期区间、文件/目录路径与消息子串通过筛选浮层组合设置。右侧检查器的文件列表在中间区域滚动，固定高度的 Info 区位于底部并可滚动；Info 将提交摘要、作者与时间、短 SHA 和复制入口与 Branches and refs 放在一起，当前分支优先。Info 不设额外外层内距，多选时相邻提交项之间的底部分割线延伸至两侧边缘。提交头底部留白收紧，让提交时间说明和引用行靠近上方提交信息。committer 与 author 身份或时间不同时才显示提交时间；身份相同时只显示日期和时间，不重复姓名与邮箱。Branches and refs 标签与引用值合并为同一文本，统一使用正文颜色和字阶，并排在提交时间说明之后。History 多选时，Info 按提交列表顺序列出所有选中提交及各自引用；短 SHA 与复制图标合为一个按钮，位于作者时间行右侧，Info 不再显示 Cherry-pick 与 Revert 底部按钮栏。点击提交立即反馈选中状态，列表与 graph 保留，文件统计和详情在后台读取，完整 patch 延后到打开 Diff。文件树展开不重建滚动容器；树形与扁平文件行及目录行的右键菜单提供 Reveal in Finder、复制绝对路径与编辑器打开，顶部不再提供复制和编辑器按钮，Tree / Flat 旁提供展开／折叠全部按钮；文件菜单的 History 进入该文件的历史。提交 message 下方展示非空 description。增删统计与状态字母使用独立间距。点击文件后，中栏整栏切换为占满高度的 Diff；单文件 Diff 顶部工具栏提供 Blame 入口，顶部返回按钮可回到 History 并保留当前提交。提交右键菜单也可显式显示整个提交的差异。所有差异入口共享 NSH DiffView；Unified/Split 由带悬停名称的单图标切换，展开／折叠按钮切换变更片段与完整文件，工具栏图标均有本地化悬停名称。提交摘要各占一行并在空间不足时尾部省略，文件名头部省略以保留末尾；增删行数靠左，其余工具靠右；变更位置按实际改动段计数。增删行使用加深的主题红绿底色，横向内容溢出使用 macOS 平台滚动指示器。当前 NSH 0.6 DiffView 的横向指示器挂在整段文件高度的内部滚动视图上，长文件中纵向滚动到底部后才容易看到。Changes 的 Diff 始终显示 `HEAD` 到工作区的完整差异；每个 hunk 复选框反映 index 状态，文件列表复选框对部分暂存的文件显示半选，完整文件模式也保留每个原始 hunk 的独立复选框与暂存状态。加载或刷新 Changes Diff 时若检测到暂存 hunk 与当前工作区 patch 冲突，会自动从 index 取消对应片段并重新计算文件树的暂存/半选状态。暂存、复制与 hunk 导航都基于原始补丁。Diff 支持按文件路径自动识别语法、软换行、显示空白与忽略空白差异、hunk 导航和复制；差异基于第一父提交，根提交与空 tree 比较。Compare 支持连续提交、所有本地/远端分支、tag、stash 端点与工作区对比，并提供 2-dot/3-dot 语义和退化态反馈；工作区比较包含暂存和未暂存的 tracked 文件。

仓库标签在本次会话内分别保留页面模式、左右面板开关、History 快速搜索、已应用筛选和列表位置。切换仓库时关闭临时弹层。检出已有分支时会更新 HEAD 与引用徽章。合并、变基、重置、删除引用或 stash 等操作实际改变提交行时，History 在后台读取最终状态并按完整提交 SHA 恢复可见位置和选中项。原可见提交消失时定位到附近仍存在的提交。Stash 后检出只读取恢复结束后的 History，恢复冲突时仍显示 Git 保留的 stash。

关闭侧栏或检查器会卸载对应面板内容。活动仓库的 refs 仍供提交徽章使用。重新打开检查器时按选中提交读取详情，当前显示的文件 Diff 会保留。

History 单选提交时，右栏文件数左侧可切换到 File Tree，浏览该提交保存的完整路径。文件树模式下隐藏变更统计、全部展开／折叠和 Tree／Flat 按钮，保留底部 Info。点击文件在中栏打开所选提交中的只读内容，返回后保留 History 的列表位置。文本使用带语法高亮的源码视图，并支持无后缀 UTF-8 和带 BOM 的 UTF-16。图片、视频与系统文档共用 Diff 原生预览。仓库标签在单选提交间保留浏览模式，多选时显示变更汇总。

**Changes Diff 编辑。** 在 macOS 上，Changes 的普通 UTF-8 文件使用 AppKit 差异编辑器，支持 LF、CRLF 和 UTF-8 BOM。Split 左栏是只读 HEAD，右栏可直接编辑，两栏独立横滚并联动纵滚。两侧行号位于中缝，拖动中间分隔线可调整两侧宽度。同一 Git hunk 用细框标出第一处到最后一处改动，框内保留各处改动的底色。HEAD 标题靠右，丢弃双箭头位于左栏行号右侧，暂存复选框留在右栏。Unified 在工作区正文中插入只读旧行，旧行可复制。切换布局复用工作区编辑器。行级、词级差异和暂存、丢弃控件随草稿更新，F7 和 Shift+F7 在正文中定位改动。工具栏提供上下文折叠、软换行及空白显示选项。

按 ⌘S 或点击保存将草稿写回工作区。草稿中的段级操作需确认先保存，随后按最新 Git 差异重新匹配选中的段。普通保存后差异归零时，正文留在中栏。草稿按仓库标签和文件保留。打开的编辑器会检查草稿来源，发现磁盘内容或 HEAD 变化时可复制草稿，或确认重新载入。关闭仓库标签、窗口或退出应用时可保存并关闭、丢弃草稿或取消，批量保存遇到首个错误时停止。交互细节见 [Changes 页面说明](../../docs/pages/changes.md)。

调试构建可用 `GITUI_MODE=changes GITUI_PROJECTED_DIFF=1 GITUI_REPO=<测试仓库>` 直接打开首个变更文件并使用 Unified 布局，供原生截图验收。主线程布局检查可用 `cargo test -p nsh-app --test projected_text_appkit`。

**Diff 原生文件预览。** 单个可预览文件默认显示变更后版本，删除文件显示变更前版本。两侧都有内容时可以切换版本。包含多个文件的补丁保留原有差异，使用 Preview file 选择候选文件。普通文本继续显示行级差异；Git 识别为二进制的 UTF-16 文本可查看解码后的源码。提交版本使用 Git 对象，工作区版本使用当前文件。提交媒体按需流式写入临时文件，退出预览后清理。

macOS 图片使用 AppKit，视频使用 NSH 原生播放控件。图片和视频画面居中并保持比例，只有超过中栏可用宽高时缩小。PDF、音频和系统已注册的其他文档类型交给 Quick Look，翻页、缩放和播放沿用系统控件。Office、iWork、字体、联系人等格式的实际显示能力取决于本机的预览支持。

Refs 主区保留 Refs 总表与 Reflog 页签，并可来回切换；工具栏的 Reflog 入口直接打开 Reflog。选择 Reflog 记录后，右侧检查器只读显示提交摘要、SHA、作者与时间、父提交和文件变更统计；不可读取的提交显示本地化错误，不会改动 HEAD、工作区或索引。工具栏不显示 Branch，Stash 按钮位于 Reflog 左侧并打开 Stash Changes 表单，两者与 Fetch／Pull／Push 使用同样的颜色与控件；Reflog 页面不显示新建分支、标签、远程和贮藏操作，左侧引用树中的分支和贮藏管理仍保留。

工具栏 Reflog 右侧的「操作日志」在中栏显示当前仓库的 Git 命令、退出码、耗时和 stdout／stderr；当前 TSX 页面位于 `tsx/pages/git-log/GitLog.tsx`，数据读取与脱敏保留在 Rust。用左右箭头切换已有日志的日期，搜索框输入时实时筛选当天的命令和输出，记录之间以细线分隔。命令、stdout 和 stderr 合计超过 6 行或 240 个字符时，条目默认折叠并显示命令摘要，可逐条展开或收起。搜索匹配完整的已记录内容。日志收集同步、提交、历史改写和其他用户 Git 操作，跳过后台查询和自动取消暂存。文件按命令开始时的本地日期追加写入 `~/Library/Caches/gitui/logs/<仓库名>-<路径哈希>/YYYYMMDD.jsonl`，设置了 `APP_HOME` 时使用其下的 `logs`。与仓库无关的命令写入 `_global`。此前保存在 `logs` 根目录的日志仍按仓库读取。单次命令最多保留 256 KiB 输出，截断会标记。写入前遮盖 URL 凭据、授权头及可识别的令牌，日志可能仍包含仓库正文或其他 Git 输出。

工具栏打开 Fetch 面板时默认勾选清理远端已删除的分支、同步标签和对所有远端执行。从指定远端打开时，默认抓取该远端。Pull 面板初次打开时默认使用 Rebase 策略，并勾选自动贮藏、恢复自动贮藏和变基本地提交。

Fetch、Pull、Push 完成后，面板状态会说明目标是否已是最新，或列出确认到的引用更新数与新增提交节点数；Push 部分拒绝会同时说明已成功和被拒绝的引用数。提交数无法确认时显示未确认，不伪装成 0；Git 原始输出仍在日志区保留。

单文件 Diff 工具栏的 Blame 入口进入独立的 Blame / File History 页面：中栏用与 Changes Diff 共用的 AppKit 源码视图显示语法高亮和逐行提交归属，归属列和正文共享一个纵向滚动视图，也可切换到该 revision 的 Diff；右侧 Changes 返回来源视图，History 按文件版本列出提交。历史文件按所选 commit 读取，工作区文件按 HEAD 读取；文件历史跟踪重命名，删除提交显示其第一父版本内容。Blame 行聚焦右侧对应提交，文件历史行则切换 blame revision。

Merge 冲突页从 Git index 读取三方版本。macOS 文本冲突使用与 Changes Diff 共用的 AppKit 编辑器，Ours / Result / Theirs 之间用两条可拖动的分隔线划分。Result 可编辑，靠近 Result 的双箭头采纳对应一侧，外侧叉号放弃该侧修改，块级操作按路径更新草稿并支持原生撤销。缺失的 stage 表示该侧删除文件，二进制冲突通过选择一侧解决。标记解决只写入并暂存当前路径；有未解决文件或未处理草稿时不能继续。Continue 会重读 Git 操作与冲突状态；若 Rebase 继续后产生下一轮冲突，会更新文件清单并打开冲突视图。Abort 也会核对确认时的操作类型，避免仓库状态改变后误放弃另一项操作。stash apply / pop 冲突作为普通 Changes 文件冲突显示，不出现操作级 Continue / Abort。详细交互见[合并冲突页说明](../../docs/pages/merge-conflict.md)。

设计稿位于 [designs/graft-git](../../designs/graft-git/)，由 design 单独维护；页面实现只引用画板与共享样式，不把 HTML/CSS 或 WebView 带进应用。

`ui` 层采用 macOS 原生刻度：正文 13、次要文字 11、元数据 11、代码 12/18、控件 22/28/32、行高 24/28、原生工具栏基准 52、主工作区紧凑工具栏 40、状态栏 24；系统刻度决定字号与控件高度。

组件画廊由 `tsx/pages/dev/ComponentGallery.tsx` 呈现，`App.tsx` 将它作为独立 NSH 窗口挂载；Rust 保留 ⌘⇧D 开关及原生菜单的窗口关闭路由。

## 数据与语言

- 语言：`src/i18n.rs` 用进程内信号保存当前语言，设置页切换后立即生效；缺键时回退英文，再缺失则返回键名。`locales` 两边的键集合由测试保证一致。
- 日期：General 页选择的格式和自定义 pattern 持久化在 `store::Settings`，由 `src/dates.rs` 提供给 History、提交详情、Blame / File History、Refs / Reflog、Git 扫描状态、Agent 日志与设置预览；Unix 时间戳按系统本地时区转换，日期筛选边界仍由 Git 按本地时区解释。
- 主题：`theme.json` 提供 light/dark token，经 `theme_overrides` 注入；深色模式与浅色模式各有一组值，`theme_tests` 与设计 CSS 逐键比对。
- 存储：会话、成功打开过的最近仓库、Git 扫描发现结果及命令面板的扫描搜索资格、设置、变更清单、快捷键、Agent 策略与审计由 `store` 读写；扫描结果与最近打开历史分开保存。欢迎页查询全部扫描结果，命令面板查询由 Git 设置启用的扫描结果。文件格式见 [crates/store/README.md](../../crates/store/README.md)。
- 截图验收：`tools/shots.sh` 用重定向的 HOME 启动应用并截图；产物写入 `files.local/shots/`（已被 `.gitignore` 排除，不提交）。`GITUI_REPO`、`GITUI_MODE`、`GITUI_SYNC`、`GITUI_FORM`、`GITUI_PALETTE`、`GITUI_SETTINGS`、`GITUI_INSPECTOR`、`GITUI_GALLERY`、`GITUI_NO_WELCOME`、`GITUI_WELCOME_FORM`、`GITUI_WELCOME_STATE`、`GITUI_WELCOME_RECENT` 可以直接进入指定页面或浮层，完整列表见脚本头注释。`GITUI_MODE=reflog` 会打开 Reflog 并选中首条记录，便于检查右侧提交信息；`GITUI_MODE=blame` 会在仓库标签页里预选第一个提交文件，便于检查 Board 19。这些开关**只在 debug 构建里读取**（`src/acceptance.rs`）：`nsh run` 是 debug，读；`nsh package` 的发布二进制不读任何 `GITUI_*`。

## Git 可执行文件

客户端启动时从 `store::Settings` 读取 Git 选择。启用 `use_system_git` 时，应用直接启动的 Git 命令使用 App 启动环境 PATH 中解析的 `git`；关闭时使用 `git_path`。打开的仓库标签页保存当前 executable 快照，设置变更后新操作使用新选择，已经启动的子进程继续运行原 executable。自定义路径无法启动时操作返回 Git 错误，不会回退到 PATH。该选择适用于仓库操作、克隆、初始化、同步、子模块、工作树和版本探测；不会传给 hooks、credential helper 等 Git 启动的外部程序。

Git 设置里的 Hook runtime 检查按需运行 `node --version`、`npm --version` 和 `npx --version`，显示当前 GitUI 进程环境能找到的工具版本；它只用于诊断，不运行仓库 hook、不修改 PATH，也不保存 Node 路径。

## Git 凭据提示

HTTP(S) 克隆、同步、远端推送/分支操作、子模块更新与 Agent 发起的同步动作，为当前操作创建单独的短路径 Unix socket。Git 仍先调用本机 credential helper；只有 helper 未提供可用凭据且 Git 实际启动 AskPass 时，App 才打开 NSH 原生窗口中的 TSX 输入页（`tsx/pages/auth/AskPass.tsx`）。提示排队、活动请求和取消仍由 Rust 管理；用户名明文显示，密码、令牌与 SSH passphrase 使用遮罩输入。输入只在 TSX 窗口的本地信号中暂存，回答只通过 AskPass helper 的 stdout 返回给 Git，不写入 Rust 快照、设置、日志、URL 或命令参数。凭据是否保存、缓存与再次使用由 Git credential helper 决定。并发操作的请求与回答按 socket 隔离。

## 本地 SSH 密钥

Credentials 页只读列出当前用户 `~/.ssh` 中可识别的公钥、指纹与相邻私钥状态；单独存在的公钥也会显示。可以复制公钥，页面不添加、生成或删除本地密钥文件。私钥内容不显示、不复制到剪贴板或写入日志；SSH agent、SSH config、系统钥匙串与 known_hosts 不由此页面管理。

## 测试

```sh
cargo test -p nsh-app        # 等价于在本目录运行 cargo test
nsh check
```

仓库根是 Cargo workspace，客户端是其中一个成员（`nsh-app`），共用根 `Cargo.lock` 与 `target/`；在仓库根直接 `cargo test` 会跑全部五个成员。测试会创建真实 Git 仓库，因此需要 PATH 中有 `git`；覆盖范围包括：

- `features/*/ops`（连同 `app/session.rs`、`app/ops.rs`）：仓库装载与错误页、暂存与 hunk 暂存、提交与钩子、同步及其稳定仓库目标、改写、reflog、引用操作、分支和远端跟踪分支斜杠树排序与折叠键、变更清单、冲突解决、过滤与对比、树形选项。
- `design`：`theme.json` 与 `designs/graft-git` 共享样式表的颜色比对；原生刻度的顺序与最低字号。
- `i18n`：两种语言的键集合一致、占位符替换、缺键回退、相对时间与日期格式。
- `ui`：守卫测试、图标 sprite、表格列宽、树节点、组件尺寸、diff 布局。
- SSH 设置：本地公钥扫描、指纹读取与路径校验；测试使用隔离临时目录。
- 其余：快捷键注册表、命令面板（常用操作、打开历史、扫描仓库搜索与去重）、菜单文案、筛选换算、确认框与变更行解析。

`theme_tests` 会读取 `designs/graft-git/project/assets/` 下的共享样式表；设计源缺失时这组测试失败。`nsh check` 对客户端执行 `cargo check`；`tools/check-ui.sh` 从仓库根目录运行。

## 改名

修改 `nsh.json` 的 `name` 即可更新界面显示名称、macOS 应用包名称和发布压缩包名称。Rust 在构建时读取该字段，双语文案通过 `%{appName}` 引用它。

## 已知限制

- 部分文件头注释滞后于实现：`src/lib.rs` 仍描述只读阶段；`src/design/metrics.rs` 仍引用 `tests/geometry.rs` 与已归档的计划。修改前以代码行为为准；设计系统口径见 [docs/design/](../../docs/design/README.md)。
- 产品范围与用户可见限制见[项目 README](../../README.md) 的「已知限制」一节。

## 相关

- [项目 README](../../README.md)
- [domain](../../crates/domain/README.md)、[git](../../crates/git/README.md)、[store](../../crates/store/README.md)、[agent](../../crates/agent/README.md)
