<img src="icon.png" width="96" alt="Zars" />

# Zars

**Branch with clarity.**

Zars 是一款桌面 Git 客户端。沿分支图查看提交历史，在同一个窗口里审查差异、整理本地修改和解决合并冲突。

[下载安装](#下载安装) · [使用说明](docs/usage.md) · [文档索引](docs/README.md)

<p>
  <img src="screenshots/zars-light.webp" width="49%" alt="Zars 浅色模式下的提交历史和差异预览" />
  <img src="screenshots/zars-dark.webp" width="49%" alt="Zars 深色模式下的提交历史和差异预览" />
</p>

## 日常操作

- **追溯代码**　选中提交查看改动，通过 Repository files 浏览该提交的完整仓库。通过文件历史和 Git Blame 查找某一行的来源。
- **整理提交**　用 Changelists 按任务分组，按文件、修改块或行选择提交范围。也可以切换到 Git 暂存区模式。
- **仓库终端**　从刷新右侧打开[内嵌终端](docs/usage.md#仓库终端)，与 Git Console 共用底部面板。
- **管理分支**　切换分支、管理标签、同步远程仓库，在 Branches 面板查看工作树和子模块。
- **解决冲突**　在三栏视图中对照双方改动，逐块选择或直接编辑中间的合并结果。
- **查看文件**　在 Files 中编辑代码、预览图片，或并排查看 Markdown 源文和渲染结果。

### 审查与定位

- 在 Changes 中查看差异，勾选文件或调整普通文本修改的块和行。多来源路径及 Staging 的范围也在 Changes 调整。提交按钮禁用时可悬停查看原因，查找操作中部分不可用命令会显示使用条件。
- 仓库选择器仅检测可见仓库。领先和落后基于本地跟踪引用，不会自动 fetch。
- ⌘P 在 Commands、Files、Text 之间切换。Text 输入后自动搜索，单击结果预览上下文，双击或按回车打开文件。全文搜索每页按文件分组，标题显示本页命中数，最多显示 1000 条，失败后可按原条件重试。
- 从编辑器打开 Git Blame 会尝试定位光标对应的 HEAD 行。未提交的新行没有历史归属，回退到附近行。Git Blame 支持 ⌘F 只读查找、区分大小写、上下匹配和按行号跳转，Esc 优先关闭查找。

## 下载安装

从 [GitHub Releases](https://github.com/liuw5367/gitui/releases) 下载对应平台的归档。Zars 调用系统 Git，打开仓库前请确认已安装 Git。

### macOS Apple Silicon

下载 `Zars-<版本>-macos-aarch64.tar.gz`，解压后将 `Zars.app` 放入「应用程序」。macOS 包使用临时签名，未经 Apple 公证，Gatekeeper 可能拦截安装。

### Windows x64 试用包

下载 `Zars-<版本>-windows-x86_64.zip`，解压并保留 `Zars.exe` 旁的 `nsh` 目录。工作流检查 ZIP、资源、版本和可执行文件架构，不启动客户端。Windows 试用版按系统 PATH 查找 Git，请先安装 Git for Windows。可以选择仓库目录或输入盘符路径。默认使用 Git 暂存区，可切换到 Changelists，支持差异审查、部分提交和储藏选中的更改。扫描仓库、读取提交模板、打开资源管理器和终端等操作需要 Windows PowerShell。可预览系统解码器支持的图片，格式和文件管理限制见[设置说明](docs/settings.md#windows-功能与限制)。Windows 版本尚未在实机验收。排障时查看 `%USERPROFILE%\.config\gitui\application.log`，详见[应用日志](docs/settings.md#应用日志)。

## 开发与验证

使用 Apple Silicon Mac、macOS 15 或更新版本和 NSH 0.12.0。构建官方 UI 组件和内嵌终端扩展需要 Rust 工具链。在仓库根目录运行 `nsh run --target macos` 启动开发宿主，运行 `sh scripts/check-ui.sh` 检查类型、测试和构建。

[开发环境与测试](docs/testing.md) · [打包与发布](docs/release.md)

## 许可

[MIT](LICENSE)
