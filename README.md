<img src="icon.png" width="96" alt="Zars" />

# Zars

**Branch with clarity.**

Zars 是一款图形化 Git 客户端。沿着分支图追踪代码演进，选中提交即可查看文件差异，按 ⌘4 可浏览该次提交的完整仓库。

用 Changelists 整理改动，按需暂存和提交。你也可以管理分支、同步远程仓库、变基、解决冲突和储藏改动。详见[使用说明](docs/usage.md)和[文档索引](docs/README.md)。

## 下载安装

从 [GitHub Releases](https://github.com/liuw5367/gitui/releases) 下载对应平台的归档。macOS 包使用临时签名，未经 Apple 公证，Gatekeeper 可能拦截安装。

### Windows x64 试用包

下载 `Zars-<版本>-windows-x86_64.zip`，解压并保留 `Zars.exe` 旁的 `nsh` 目录。工作流检查 ZIP、资源、版本和可执行文件架构，不启动客户端。Windows 试用版按系统 PATH 查找 Git，请先安装 Git for Windows。可以选择仓库目录或输入盘符路径。默认使用 Git 暂存区，依赖 macOS 的扫描、图片解码、文件管理和部分提交等功能暂不可用。当前仅做代码级适配，未在 Windows 实机验收。排障时查看 `%USERPROFILE%\.config\gitui\application.log`，详见[应用日志](docs/settings.md#应用日志)。

## 开发

下列命令均在仓库根目录运行。Zars 使用 NSH 和 TSX 开发，不依赖应用层 Rust、Node.js 运行时或 WebView。开发和验证环境为 Apple Silicon、macOS 15 或更新版本、Apple Git 和通过 Homebrew 安装的 NSH 0.11.0。原生集成脚本还需要 Python 3。首次运行需要联网下载锁定的依赖。

NSH 的 `application` 权限用于注册 [macOS 原生菜单](docs/usage.md#macos-菜单)和处理应用重新打开。

`picker` 用于历史版本另存为时选择目标文件，不增加用户主目录的通用读写权限。

```sh
nsh --version
nsh run --target macos
```

`nsh run --target macos` 从根目录加载 `App.tsx` 和 `nsh.json`，启动支持热重载的 AppKit 开发宿主。按 ⌘⇧D 打开组件 Gallery。

### 提交时格式化

开发机需要 Node.js 22.22.1 或更新版本和 pnpm 12，仅用于开发，不是应用运行时依赖。每次克隆后在仓库根目录安装本地依赖并启用钩子：

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run hooks:install
```

提交时，Oxfmt 会格式化已暂存的 TS、TSX、JSON、Markdown 和 YAML（`.yaml`、`.yml`），并将结果纳入提交。部分暂存文件中的未暂存改动不会一并提交。修改钩子命令后，重新运行 `pnpm run hooks:install`。

## 验证与发布

运行 `sh scripts/check-ui.sh` 执行类型检查、无头测试和 Release 构建。原生场景与截图见[测试指南](docs/testing.md)，打包和自动更新见[发布流程](docs/release.md)。

## 许可

Zars 采用[基于 MIT 的自定义许可](LICENSE)，附加 No Claude 条款。禁止 Anthropic 直接或委托他人使用本项目训练或改进 Claude。个人可以使用 Claude 或 Claude Code 开发、审查和维护本项目。第三方代码和资源沿用各自的许可，见[第三方软件声明](THIRD_PARTY_NOTICES.md)。
