# GitUI 桌面组件设计

目标是让 macOS 15 上的仓库浏览和提交操作保持紧凑、易读。窗口跟随系统明暗模式，使用实色表面，避免依赖特定系统版本的玻璃效果。

## 布局和操作

顶部按仓库、分支、版本组织上下文。左栏默认 Changes，Branches 和 Commit 在同一位置切换。选择历史记录时展示 Commit，右侧保留历史与 Diff。窄窗口优先保留提交主题、日期和版本，先收起作者。文件树模式菜单与筛选同行。

历史列表与分支列表仅显示八位短 SHA。详情可以展开完整值。工具栏和详情的复制按钮紧邻短 SHA，始终复制完整 ID。正文用 Selectable，输入框和原生 DiffView 自行处理选区与快捷键。单行 Label 仅用于可截断的短标签。

## 组件边界

| 位置 | 负责的行为 |
| --- | --- |
| src/design/theme.ts | 系统外观、语义颜色、文字层级、控件尺寸与减少动态效果 |
| src/ui/Controls.tsx | 文字、按钮、分段选择和共用输入外观。调用方提供状态和事件 |
| src/ui/Icon.tsx | 用 Image 绘制已选 Lucide SVG。新增图标沿用同源和许可 |
| src/ui/Tabs.ts | 使用 nsh-ui-sdk 的 tabs primitive 管理选择行为 |
| src/ui/Copy.tsx、Sha.tsx | 选择、复制反馈和版本号展示 |
| src/ui/files | 文件图标、状态、层级和选择规则 |
| src/repository | Git 操作、写入保护、筛选节流、键盘命令和布局 |

沿用 NSH 原生 Input、MenuButton、List、DiffView 的交互。已有 SDK primitive 与应用主题配合使用，不叠加另一套全局皮肤。菜单项、确认条件和异步写入锁由业务代码决定。相同外观优先复用样式，只有行为一致时才抽取组件。

## 状态与可读性

普通文字用 ink，补充信息用 muted，交互强调用 accent。文件名与状态字母共用 statusTone，增删数分别使用 positive 和 negative，保留符号和状态字母。文件图标按类型选择，目录使用方向箭头。选中背景使用 selected，图标按钮保留可访问名称，禁用时不触发操作。

## 验收

用 ⌘⇧D 打开 Gallery。检查按钮禁用、分段选择、文件状态、搜索输入及文本复制。运行仓库根目录的 tools/check-ui.sh 和 tools/check-ui.sh --target macos，再用 tools/shots.sh 自动生成临时仓库截图。检查常规和深色窄窗口的工具栏、SHA、文件统计及 Diff。截图只保留在 files.local/shots/，原生菜单、键盘和动态行为另做交互验证。

## 密度与度量

尺寸均为逻辑点。小字 11 用于 SHA 和统计，辅助标签 12，正文 13，标题 15，Gallery 页标题 22。文件图标 13、小操作 14、普通图标 16、仓库标识 18。文件行 22，历史行 28。虚拟列表估计高度、实际行高和提交线 SVG 共用尺寸，避免滚动时行位置跳动或图线断开。工具栏 46，状态栏 26。主题切换沿用系统外观，系统开启减少动态效果时跳过布局动画。
