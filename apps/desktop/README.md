# GitUI Desktop

macOS 原生 TSX 应用，使用 Apple Silicon Homebrew NSH 0.10.1。进入本目录运行 `nsh run`。不依赖应用层 Rust 或 Node。当前只读浏览本地仓库，暂不执行暂存、提交或远程同步。

## 浏览仓库

- ⌘O 使用固定的 macOS choose folder 脚本选目录，或在 Welcome 输入绝对路径。支持工作树子目录。⌘K 搜索最近仓库，Esc 关闭。只在打开成功后更新最近 20 个工作树，下次恢复首项。
- Changes 默认显示 Default Changelist。Staging 切换为分区视图。一个文件两侧都有变化时会显示两行，Index 表示暂存部分，两行统计和差异独立。分组的创建、移动和勾选提交尚未开放。底部输入仅保留草稿。
- List 平铺，Tree 显示目录层级，Compact 合并单子目录链。加减号展开或折叠全部，搜索时临时展开。⌘ 和 Shift 点击多选。滑杆按钮控制增删行数显示。二进制和未跟踪文件没有数字统计。
- Branches 定位分支和标签并保留左栏。目标尚未加载时暂置于列表顶部。点击历史行进入 Commit，显示详情和变更文件树。合并提交对比第一父提交。完整历史快照树和多提交比较尚未接入。
- History 按拓扑顺序每次读取 200 条，滚动或点击 Load more 继续。消息搜索覆盖全部引用，至少四位十六进制输入还会尝试按提交号定位。已加载行保存在当前会话中，尚未采用滑动窗口淘汰。外部引用变化时请先刷新。
- Diff 使用原生 DiffView，支持 Unified / Split、拖动分隔线、最大化和关闭。二进制、冲突和无法安全解码的文本不展开。补丁预览限制为 2,097,152 个 JS 字符单元。
- ⌘R 或重新激活应用后刷新。Activity 保留最近 60 条命令类型、耗时和退出码，错误详情可复制。关闭主窗口或切换工作树会取消读取任务。Dock 重开恢复最近仓库。
- 最近仓库、工作树分组及草稿使用 NSH Storage，独立于旧客户端。Git 使用环境 PATH 中的 git，按参数数组传递 -C，关闭可选锁、fsmonitor、外部 diff 和 textconv。请只打开可信本地仓库。

## 组件和验证

⌘⇧D 打开独立 Gallery。交互使用 nsh-ui-sdk 0.16.0，版本由 nsh.lock 固定。nsh-icon-lucide 0.2.5 的原生模块要求 Cargo，从其 tsx/index.ts 选取 Lucide 1.43.0 SVG 常量，通过 NSH Image 绘制。图标和许可位于 src/ui。

在本目录运行以下命令。原生测试需要登录图形桌面，集成测试只在临时目录创建仓库。Preview.tsx 保留旧原型用于组件和窗口回归，正式入口 App.tsx 由 integration.py 直接驱动。

```sh
sh verify.sh
sh verify.sh --target macos
python3 integration.py
python3 integration.py --stress
../../tools/shots.sh
nsh package --target macos --sign - -o .nsh/package
```

无头验证包含旧原型 10 次关窗重开。原生集成检查工作区、暂存区、历史、跨页搜索、切换和 Index 不变。压力模式额外切换提交 100 次和仓库 20 次，输出 NSH 性能采样。截图在 files.local/shots。打包使用本地签名。
