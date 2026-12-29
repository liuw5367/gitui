# 打包与发布

## 0.5.0 升级检查

应用 ID 从 `dev.gitui.desktop` 改为 `com.liuw5367.gitui`，配置文件仍为 `~/.config/gitui/storage.json`。发布前用旧版安装包验证更新、重启和设置保留情况，尤其检查尚未迁移的 NSH Storage 数据。

## macOS 打包

本地验收默认使用预构建宿主，跳过 Rust 编译。仅对打包命令精简 `PATH`，保留当前终端的工具配置。以下命令使用临时签名，无需更新签名密钥，也不会上传产物。

```sh
PATH=/usr/bin:/bin:/usr/sbin:/sbin ./scripts/nsh.sh package --target macos --sign - -o .nsh/package
codesign --verify --deep --strict .nsh/package/Zars.app
```

脚本会查找 Homebrew 安装的 NSH。其他安装位置可先执行 `export NSH_BIN="$(command -v nsh)"`。

仅在验证客户端体积时保留包含 `cargo` 和 `rustc` 的原始 `PATH`，让 NSH 编译裁剪版宿主。单独输出到体积验证目录，检查日志确认未回退到预构建宿主。

```sh
./scripts/nsh.sh package --target macos --sign - -o .nsh/size-check
du -h .nsh/size-check/*.tar.gz
```

裁剪版归档曾约为 14–15 MiB，完整预构建版约为 22 MiB，实际体积以本次产物为准。编译缓存位于已忽略的 `target/`，删除后下次编译会重新生成。使用者无需安装 Rust。

## GitHub Release

[Release](../.github/workflows/release.yml) 仅检查 `main` 推送。将 `nsh.json` 的 `version` 从已有版本提高后，工作流并行打包 macOS Apple Silicon 和 Windows x64，校验两个归档，签名同一份更新清单，再发布一个 GitHub Release。新建分支、仅改 `build` 或推送到 `develop` 不发版。

仓库需配置 `GITUI_UPDATE_SECRET`。签名、产物和失败重试见[更新与发布流程](#github-actions-发布)。macOS 使用临时签名，未经 Apple 公证，其他 Mac 的 Gatekeeper 可能拦截安装。

## GitHub Actions 发布

工作流使用完整提交 SHA 固定 Action，同行注释标记对应的发布版本。升级时核对上游发布标签和 SHA，并一起检查产物上传与下载的参数兼容性。`NSH_VERSION` 单独控制安装的 NSH 版本。

1. 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加 `GITUI_UPDATE_SECRET`，值为当前 `updater.publicKey` 对应的 NSH `.secret` 文件内容。不要重新生成一对密钥来替换旧客户端已信任的公钥，也不要把私钥提交到 Git 或上传为附件。发布使用 Actions 自带的 `GITHUB_TOKEN`，发布任务需要 `contents: write`。
2. `Release` 只监听 `main`。比较推送前后的 `nsh.json.version`，只接受递增的三段正式版本。首次建分支、之前没有配置文件、版本相同或只改 `build` 时跳过。版本回退、非法版本和指向其他提交的同名标签会阻止发布。首版也需要在已有 `main` 上提高版本。
3. 两个只读打包任务使用 NSH 0.11.1 并执行类型检查。macOS 15 ARM64 解压最终归档，校验临时签名、ARM64 架构和版本，Windows Server 2022 检查 ZIP 完整性、应用 ID、资源、版本、PE x64 架构，以及运行 Git 和 Windows PowerShell、选择目录、获取主目录和应用重启所需的权限。任一任务失败都不会进入发布。归档及各自的 SHA-256 校验文件保留七天。
4. Ubuntu 发布任务取回两个归档，核对打包时生成的 SHA-256 摘要并复查 Windows 包。按上一正式版到目标提交的范围[生成发布说明](#自动整理发布说明)，首版使用截至该提交的历史。仅在合并清单签名步骤读取更新密钥。
5. 同一份 `v<版本>` 草稿上传 `Zars-<版本>-macos-aarch64.tar.gz`、`Zars-<版本>-windows-x86_64.zip`、`latest.json`、`latest.json.sig` 和 `SHA256SUMS`，以及清单中列出的可用补丁。全部上传成功后公开为 Latest。失败时重跑原工作流，过期归档需重跑所有任务。同一提交可继续使用草稿，已公开版本不覆盖。
6. 更新窗口的「安装并重启」通过 NSH 应用权限退出并重新启动进程，`nsh.json` 必须保留 `capabilities.application: true`。打包脚本会检查产物中的 `capabilities.json`，缺少权限时拒绝出包。0.1.0 未包含该权限，更新时会下载并替换应用，但旧进程不退出、新版本不启动；使用 0.1.0 的机器需手动安装 0.2.0 或更新版本一次，之后可通过更新窗口安装并重启。

### 自动整理发布说明

在 GitHub 仓库的 Settings → Secrets and variables → Actions → New repository secret 中添加 `DEEPSEEK_API_KEY`。此密钥可选，仅注入正式发布任务的 Write release notes 步骤。应用和安装包不包含密钥。推送 develop、普通构建和离线测试均不会请求 DeepSeek。

两个平台的归档校验通过后，[生成脚本](../scripts/release/release_notes.py)读取目标提交的应用名称、版本和上一正式标签，向 DeepSeek 发送带临时编号的提交标题和简短正文。相同标题的提交保留各自编号。标题和正文不做字符截断。脚本跳过常见凭据、邮箱、链接和代码块，不读取文件差异或作者字段。过滤无法识别所有敏感内容，启用前请确认提交消息可以交给外部服务处理。

- 使用 `deepseek-flash` 按业务模块和功能合并相关变更，区分新增功能、功能优化、性能与稳定性、问题修复和其他。摘要条数由实际变化决定，不设置目标条数。提交较多时分批总结，再合并批次摘要并保留原始提交关联。
- 模型为每条摘要返回对应的输入编号。脚本使用能对应到 Git 记录的编号生成链接，直接采用模型文案，不检查文案长度、语言、分类或 Markdown 格式。若返回内容无法解析为关联结构，则直接使用原文，无法附提交链接。应用更新清单只包含模块和摘要，GitHub Release 在每条摘要末尾附可点击的短 SHA，链接指向完整提交。存在上一正式标签时，GitHub 页面另附完整变更链接。
- 网络错误、超时、HTTP 408、429 或服务端错误会在 2 秒后重试一次，单次请求最多等待 60 秒。缺少密钥、鉴权失败、请求失败、生成未完成或重试失败时，回退到 Git 提交标题列表。应用不附提交号，GitHub Release 为每条标题附提交链接。回退列表直接使用 Git 提交标题，请勿在标题里放置敏感信息。
- 查看 Actions 的 Write release notes 步骤。回退警告包含 HTTP 状态和尝试次数、网络错误类型或生成未完成原因。日志不输出密钥、提交正文或模型原文。Git 读取、写文件、归档校验和签名失败仍会阻止发布。

在仓库根目录离线检查，可将 `v0.3.0` 替换为本地已有的正式标签。首版省略 `--base`。以下命令不会创建标签或发布版本。

```sh
python3 scripts/release/test_release_notes.py
mkdir -p .tmp
python3 scripts/release/release_notes.py --offline --base v0.3.0 --head HEAD \
  --output .tmp/release-notes.md --github-output .tmp/github-notes.md
```

如需本地预览真实摘要，在当前终端单独配置 `DEEPSEEK_API_KEY` 并移除 `--offline`。这会向 DeepSeek 发送上述数据并消耗 API 额度。GitHub Actions 的 Secret 不会自动同步到本机。

### 桌面增量更新

发布任务从上一正式版下载 `SHA256SUMS` 和对应平台的归档，逐一核对摘要。首版、找不到摘要或下载不到旧归档时，相应平台只提供完整包。已下载的归档摘要不一致则停止发布。NSH 用 `update-manifest --previous` 生成可用的 `.patch`，与完整包一起写入同一份签名清单。补丁也纳入 `SHA256SUMS`，只上传本次清单引用的补丁。无需新增签名密钥。

客户端从 Latest Release 获取清单，验证签名，再从固定标签下载。支持增量的 NSH 在本机版本及内容匹配时优先下载补丁，补丁损坏时回退到完整包。跨多版升级仍有完整归档。设置页沿用 NSH 原生更新入口。

本地可将存放已校验旧归档的目录作为 `manifest.sh` 第三个参数，省略发布说明时第二个参数传空字符串。运行 `python3 scripts/release/patch_probe.py` 用临时密钥、独立应用 ID 和本机 HTTP 服务验证 macOS 补丁下载及损坏回退，不安装或发布。

对外测试时，先安装旧版，在设置中点击「检查更新」，确认能发现新版、安装并重启。临时签名的应用在其他 Mac 上可能被 Gatekeeper 拦截；此工作流不调整 Gatekeeper 设置。

本地仅打包 macOS 可运行 `bash scripts/release/package-release.sh --archive-only`。在 `.nsh/package/v<版本>/` 放入两个同版本归档后，运行 `bash scripts/release/manifest.sh .nsh/package/v<版本>` 生成双平台更新清单。签名默认读取 `~/.config/gitui/update-signing/release.secret`，也可由 `GITUI_UPDATE_KEY` 指定文件路径。将 Markdown 文件路径作为第二个参数可把发布说明写进更新清单。产物在 `.nsh/package/v<版本>/`，脚本本身不上传。再运行 `python3 scripts/release/update_probe.py`，确认旧版本探针发现新版本并拒绝被修改的清单；该探针不下载或安装更新。

## 随包许可

NSH 通过静态资源导入收录项目许可、[第三方软件声明](../THIRD_PARTY_NOTICES.md)、Apache 2.0 正文、SDK NOTICE 和图标许可。macOS 打包脚本与 Windows ZIP 检查逐一核对内容。升级 NSH、界面 SDK 或图标时同步核对上游许可、版权和归属声明。

## 发布前验收

- [ ] 在干净的工作区执行两套 UI 检查、原生集成套件和 [独立包生命周期测试](testing.md#专项验证)。在临时仓库测试未保存的文件、合并草稿及 Git 写入期间的退出保护。
- [ ] 核对 macOS 归档的签名、架构、版本、应用 ID、更新权限及包内 MIT 与第三方声明。在旧版本副本上确认配置、最近仓库和草稿保留。
- [ ] 按 [Windows 手动验收](testing.md#windows-x64-试用包手动验收) 核对实包启动、Git、路径、暂存提交、日志和更新。在实际验证前保留试用说明。
- [ ] 核对发布版本、双平台归档及摘要。使用已部署客户端信任的更新公钥验证正式清单，在测试环境确认安装及重启。临时测试密钥只用于隔离的本机回归。

签名或清单校验失败、配置迁移丢失数据、写入被退出中断时暂停发布。记录平台、版本、触发步骤和脱敏日志，修复并复验后再继续。
