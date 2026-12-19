# GitUI Desktop

macOS 原生 TSX 入口，使用 Apple Silicon Homebrew NSH 0.10.1。进入本目录运行 `nsh run`。使用 `sh verify.sh` 在系统 PATH 下检查、测试并构建。不依赖 Cargo 或 Node。

交互使用 nsh-ui-sdk 0.16.0，版本由 nsh.lock 固定。nsh-icon-lucide 0.2.5 的原生模块要求 Cargo，因此从它的 tsx/index.ts 按名称选取 Lucide 1.43.0 SVG 常量，通过 NSH Image 绘制。图标和许可位于 src/ui，增补时保持来源版本一致。

按 ⌘⇧D 打开独立 Gallery，左侧按控件、文字、颜色与图标分类，右侧滚动查看示例。仓库根执行 `tools/shots.sh` 截取原生窗口到 files.local/shots/。

窗口原型使用内置示例仓库。顶部仓库切换器支持 ⌘K 搜索与 Esc 关闭。Git 写入和远程按钮禁用，原型不读写用户仓库。

左栏默认 Changes。Branches 定位提交并保持在分支列表，点击历史行打开 Commit 和首个文件的 Diff。下方使用原生 DiffView，可拖动水平分隔条、切换 Unified / Split、最大化和关闭。历史图仅表示示例线性记录。

切换仓库时仅在窗口内保存各仓库的搜索和提交草稿。关闭主窗口会丢弃示例会话和草稿，Dock 重开后回到默认 Changes。无头测试包含 10 次关闭重开；macOS 原生驱动不支持模拟 reopen，仅执行 App.test.tsx。窗口关闭不保证进程 RSS 立即下降。

内容选区和复制按钮使用系统剪贴板。临时提示可悬停暂停或点击关闭。打包使用 `nsh package --target macos --sign - -o .nsh/package`，仅供本地验证。

Git 读取使用 PATH 中的 git，参数数组传递 -C 工作目录，关闭可选锁与 fsmonitor。日志仅记录子命令、耗时与退出码。读取任务随会话取消，默认超时 30 秒。

正式入口支持 ⌘O 调用固定的 macOS choose folder 脚本，也可直接粘贴绝对路径。最近 20 个工作树根目录存在应用 Storage 中。Preview.tsx 仅供旧示例回归。
