# GitUI

GitUI 是用 NSH 和 TSX 开发的 macOS 原生 Git 客户端，不依赖应用层 Rust、Node.js 运行时或 WebView。支持查看提交历史和文件差异、管理 Changelists、暂存和提交、分支与远程同步，以及变基、解决冲突和储藏。

下列命令均在仓库根目录运行。开发和验证环境为 Apple Silicon、macOS 15 或更新版本、Apple Git 和通过 Homebrew 安装的 NSH 0.10.1。原生集成脚本还需要 Python 3。首次运行需要联网下载锁定的依赖。

NSH 的 `application` 权限用于注册 [macOS 原生菜单](docs/usage.md#macos-菜单)和处理应用重新打开。

## 开发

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

## 测试

```sh
sh scripts/check-ui.sh                     # 类型检查、全部无头测试和 Release 构建
sh scripts/check-ui.sh --target macos      # 类型检查、App 与 Diff 原生用例和 Release 构建
python3 scripts/integration/run.py --list  # 查看按功能拆分的页面场景、专项模块与子用例
python3 scripts/integration/run.py workspace # 只运行指定页面场景或模块
python3 scripts/integration/run.py branches tag-order # 只运行模块内的指定子用例
sh scripts/integration/shots.sh            # 运行截图场景并写入 files.local/shots/
```

原生页面测试已按功能和模块拆分，每个场景使用独立临时仓库与内存测试存储，可按改动范围只运行相关部分，不会读取或改动本机 GitUI 配置。`python3 scripts/integration/run.py all` 运行全部常规原生测试，`python3 scripts/integration/integration.py --list` 列出页面场景。原生测试需要登录 macOS 图形桌面。集成测试使用一次性 Git 仓库；需要持久的手工验收样例时，可运行 `bash scripts/fixtures/gen-repo.sh`，默认生成到 `.tmp/fixtures/repo`。专项测试命令见[使用说明与验证](docs/usage.md#专项验证)。

## macOS 打包

本地验收用临时签名，不需要更新签名密钥，也不会上传产物：

```sh
nsh package --target macos --sign - -o .nsh/package
codesign --verify --deep --strict .nsh/package/GitUI.app
```

NSH 在打包机有可用工具时按应用功能裁剪宿主，缺少工具时可回退到完整预构建宿主。使用者无需安装 Rust。

打包机的 `PATH` 中有 `cargo` 和 `rustc` 时，NSH 会从自带的宿主源码编译裁剪版 macOS 宿主，并在仓库根目录生成 `target/` 缓存和 `target/runner/nsh-app--macos-app`；这不是应用层 Rust，也不影响运行时依赖。裁剪后的归档约 14–15 MiB，完整预构建宿主约 22 MiB。`target/` 已在 `.gitignore` 中，可安全删除，下次打包会重新编译；不想生成它时可让 `PATH` 中找不到 Cargo 以回退完整宿主，例如 `PATH=/usr/bin:/bin:/usr/sbin:/sbin nsh package --target macos --sign - -o .nsh/package`。

## GitHub Release

[Release GitUI](.github/workflows/release.yml) 仅检查 `main` 推送。将 `nsh.json` 的 `version` 从已有版本提高后，工作流并行打包 macOS Apple Silicon 和 Windows x64，校验两个归档，签名同一份更新清单，再发布一个 GitHub Release。新建分支、仅改 `build` 或推送到 `develop` 不发版。

仓库需配置 `GITUI_UPDATE_SECRET`。签名、产物和失败重试见[更新与发布流程](docs/SETTINGS_DESIGN.md#github-actions-发布)。macOS 使用临时签名，未经 Apple 公证，其他 Mac 的 Gatekeeper 可能拦截安装。

## 脚本目录

`scripts/check-ui.sh` 是日常检查入口。其他脚本按用途放在 `scripts/integration/`（原生集成与截图）、`scripts/performance/`（压力与内存验证）、`scripts/fixtures/`（样例仓库）和 `scripts/release/`（打包发布与更新验证）。

## 文档

在 History 单选提交后，按 ⌘4 可查看该次提交的完整仓库。其它操作见[使用说明](docs/usage.md)，组件设计、差异和性能说明见[文档索引](docs/README.md)。

## Windows x64 试用包

从 GitHub Release 下载 `GitUI-<版本>-windows-x86_64.zip`，解压并保留 `GitUI.exe` 旁的 `nsh` 目录。工作流检查 ZIP、资源、版本和可执行文件架构，不启动客户端。Git 路径、访达等系统集成仍以 macOS 为主，Windows 运行兼容性待验证。
