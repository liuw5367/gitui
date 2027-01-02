# 测试与验证

## 开发

下列命令均在仓库根目录运行。Zars 使用 NSH 和 TSX 开发，仅系统伪终端连接使用 Rust 扩展，不依赖 Node.js 运行时或 WebView。开发和验证环境为 Apple Silicon、macOS 15 或更新版本、Apple Git 和通过 Homebrew 安装的 NSH。官方 nsh-ui 组件需要可用的 cargo 和 rustc，首次运行会编译宿主。原生集成脚本还需要 Python 3。首次运行需要联网下载锁定的依赖。

NSH 的 `application` 权限用于注册 [macOS 原生菜单](usage.md#macos-菜单)和处理应用重新打开。

`picker` 用于历史版本另存为时选择目标文件，不增加用户主目录的通用读写权限。

```sh
nsh --version
nsh run --target macos
```

`nsh run --target macos` 从根目录加载 `App.tsx` 和 `nsh.json`，启动支持热重载的 AppKit 开发宿主。按 ⌘⇧D 打开组件 Gallery。

### 内嵌终端

在临时目录启动真实 Shell，使用以下命令验证工作目录、单会话、UTF-8 输出、尺寸变化以及面板切换。原生测试会运行用户登录 Shell，单独执行。

```sh
cargo test --locked --manifest-path ext/zars-pty/Cargo.toml
./scripts/nsh.sh test tests/native/Terminal.test.tsx --target macos
```

Windows 实机需检查 PowerShell、CMD 和可选的 PowerShell 7。覆盖中文及空格目录、首个提示符、Tab 补全、Ctrl+C、缩放、退出与重新打开。macOS 另从 Finder 启动并检查 PATH、中文输入法和粘贴。两端都要确认收起、切库和切换 Git Console 时保留会话，退出应用后 Shell 已结束。

### 提交时格式化

开发机需要 Node.js 和 pnpm，仅用于开发，不是应用运行时依赖。pnpm 版本见 `package.json` 的 `packageManager`。每次克隆后在仓库根目录安装本地依赖并启用钩子。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run hooks:install
```

提交时，Oxfmt 会格式化已暂存的 TS、TSX、JSON、Markdown 和 YAML（`.yaml`、`.yml`），并将结果纳入提交。部分暂存文件中的未暂存改动不会一并提交。修改钩子命令后，重新运行 `pnpm run hooks:install`。

## 检查入口

简单的样式、间距和菜单顺序调整可仅做静态检查，无需每次运行自动测试。涉及 Git 写入、状态流转或原生交互逻辑时，按风险选择相关测试。用户明确指定验证范围时遵循该范围。

| 改动范围                 | 重点验证                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| 基础控件与公共组合       | 对照 [Gallery 和实际页面](components.md#gallery-验收步骤)，检查正常、禁用、加载和错误反馈 |
| 主题、字体与密度         | 检查明暗、字号、系统强调色、预览取消及独立窗口恢复                                        |
| 工具栏、列表与响应式布局 | 用窄窗口、大字号和长路径检查关键操作是否可见可用                                          |
| 弹窗、搜索与快捷键       | 在原生宿主检查焦点、Enter、Esc、输入法组词和关闭顺序                                      |
| Git 写入                 | 使用临时仓库，核对确认条件、失败处理和实际仓库状态                                        |

升级 NSH 或 nsh-ui 前，核对版本兼容性、组件接口、主题令牌和生成类型。升级后验证原生构建、控件默认外观、主题派生、用户外观恢复、弹窗键盘焦点与窄窗口布局。逐项复核已有兼容代码，官方能力覆盖且回归通过后移除多余适配。

测试、性能探针与发布脚本通过 [scripts/nsh.sh](../scripts/nsh.sh) 调用 NSH。优先使用环境变量 `NSH_BIN` 指定的可执行文件，其次查找当前脚本的 PATH，最后检查 Homebrew 常用目录。部分测试会精简 PATH，自定义安装时可先执行 `export NSH_BIN="$(command -v nsh)"`。

```sh
sh scripts/check-ui.sh                     # 类型检查、全部无头测试和 Release 构建
sh scripts/check-ui.sh --target macos      # 类型检查、App 与 Diff 原生用例和 Release 构建
CARGO_NET_OFFLINE=true sh scripts/nsh.sh test tests/UiTheme.test.tsx tests/GalleryAppearance.test.tsx tests/GalleryOverlap.test.tsx # 主题预览与恢复
python3 scripts/integration/run.py --list  # 查看按功能拆分的页面场景、专项模块与子用例
python3 scripts/integration/run.py workspace # 只运行指定页面场景或模块
python3 scripts/integration/run.py branches tag-order # 只运行模块内的指定子用例
sh scripts/integration/shots.sh            # 运行截图场景并写入 .tmp/shots/
```

README 展示图可在 macOS 图形桌面运行 `python3 scripts/integration/readme_shots.py` 重新生成。此脚本需要 Python 的 Pillow，输出无损 WebP 到 `screenshots/`。

原生页面测试已按功能和模块拆分，每个场景使用独立临时仓库与内存测试存储，可按改动范围只运行相关部分，不会读取或改动本机 Zars 配置。`python3 scripts/integration/run.py all` 运行全部常规原生测试，`python3 scripts/integration/integration.py --list` 列出页面场景。原生测试需要登录 macOS 图形桌面。集成测试使用一次性 Git 仓库；需要持久的手工验收样例时，可运行 `bash scripts/fixtures/gen-repo.sh`，默认生成到 `.tmp/fixtures/repo`。

## 脚本目录

`scripts/check-ui.sh` 是日常检查入口。其他脚本按用途放在 `scripts/integration/`（原生集成与截图）、`scripts/performance/`（压力与内存验证）、`scripts/fixtures/`（样例仓库）和 `scripts/release/`（打包发布与更新验证）。

系统 Git、临时根目录、探针 PATH 和 NSH 入口集中在 [probe_paths.py](../scripts/probe_paths.py)。Shell 测试的系统搜索路径由 [test-env.sh](../scripts/test-env.sh) 设置。客户端固定调用的 macOS 系统工具见 [platform.ts](../src/platform.ts)，修改时需同步核对 nsh.json 的执行权限。

## 专项验证

按测试目标选择入口。可用模块和子用例以 `python3 scripts/integration/run.py --list` 输出为准。

| 验证目标                                      | 命令                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 提交选择和仓库切换                            | `python3 scripts/integration/run.py stress`                                                          |
| 只测 100 个冲突块的滚动、导航、撤销和草稿恢复 | `python3 scripts/integration/merge_blocks.py stress`                                                 |
| 编辑标签、外部文件变更和 Markdown 分栏        | `python3 scripts/integration/run.py editor tabs external markdown`                                   |
| 3 万行编辑器反复打开和关闭                    | `python3 scripts/performance/memory.py --surface editor --surface-lines 30000 --cycles 40 --regions` |

总入口把 `stress` 识别为独立模块。若只运行冲突压力用例，直接调用上表中的 `merge_blocks.py`。内存采样见[回归方法](performance.md#回归方法)和[当前工作区的生命周期](memory-lifecycle.md#当前工作区的生命周期)。

- `python3 scripts/performance/lifecycle.py --cycles 20` 在临时目录构建独立签名测试包，验证写入时关窗保护、Gallery 独立存活、最后窗口退出、重启、配置与日志轮换。脚本使用临时配置，禁用联网检查。
- `python3 scripts/performance/memory.py --images --image-count 100 --regions` 依次加载 100 对图片。该探针会特意保留无窗口进程以测量资源回收。

以下命令从仓库根目录运行。页面测试按功能和模块拆分，每个场景使用独立临时仓库与内存测试存储，可按改动范围只运行相关部分，不会读取或改动本机 Zars 配置。[组件设计](components.md#gallery-验收步骤)和 [Diff 设计](diff.md)列出 Gallery 的验收项。交互依赖由 `nsh.lock` 固定，Lucide SVG 常量和许可位于 `src/ui/`。

```sh
python3 scripts/integration/run.py --list              # 查看页面场景、专项模块与子用例
python3 scripts/integration/run.py workspace           # 工作区、暂存与提交详情
python3 scripts/integration/run.py appearance          # 宽窄窗口、明暗色和三档密度
python3 scripts/integration/run.py keyboard            # 焦点恢复、弹层关闭和原生菜单选择
python3 scripts/integration/run.py diff                # 差异视图、工具栏与输出日志入口
python3 scripts/integration/run.py askpass             # 隔离系统凭据，模拟输入并检查助手优先级、遮罩和取消
python3 scripts/integration/run.py output              # Git 输出日志、完整命令与输出、失败输出
python3 scripts/integration/run.py repos               # 多仓库切换与历史导航
python3 scripts/integration/run.py history             # 历史筛选、对比与文件历史
python3 scripts/integration/run.py history-details     # 分支包含、标签、父子导航、高级筛选、指定版本与方向交换
python3 scripts/integration/run.py history-large       # 100001 条历史、102 个分支、深页定位与 HEAD 往返
python3 scripts/integration/run.py history-paging      # 大仓库历史分页与作者筛选
python3 scripts/integration/run.py write               # 全部写入场景（提交、钩子、修订、推送与文件操作）
python3 scripts/integration/run.py write-cancel        # 取消 Pull 确认、停止抓取和推送、检查进程退出并再次抓取
python3 scripts/integration/run.py write-permission    # 临时仓库的分支引用只读，核对提交失败保护
python3 scripts/integration/run.py write-guarded       # 外部索引锁、切换受阻和自动储藏还原
python3 scripts/integration/run.py write-hooks         # 只跑提交钩子错误弹窗与修订
python3 scripts/integration/run.py toolbar             # 变更列表工具栏
python3 scripts/integration/run.py history-patch       # 历史目录回退、跨分支拣选、本地改动保护、多文件冲突确认和取消
python3 scripts/integration/run.py file-menu           # 文件右键菜单
python3 scripts/integration/run.py navigation          # 差异块导航
python3 scripts/integration/run.py editor blame        # 从行追溯跨改名进入提交并返回编辑器
python3 scripts/integration/run.py editor guard        # 切换侧栏、退出提交详情、恢复草稿与关闭确认
python3 scripts/integration/run.py editor tabs         # 只跑编辑器标签交互
python3 scripts/integration/run.py editor markdown     # Markdown、SVG 源码和渲染切换
python3 scripts/integration/run.py editor external manage  # 外部修改、草稿对照与文件树操作
python3 scripts/integration/run.py file_operations     # 在临时目录验证重名、文件替换与废纸篓操作
python3 scripts/integration/run.py blob_export         # 历史对象原始字节、只读副本和禁止覆盖
python3 scripts/integration/run.py media               # 透明图、冲突版本、暂存图片与真实索引保护
python3 scripts/integration/run.py rewrite commit_tree commit_parts  # 提交范围与部分提交
python3 scripts/integration/run.py branches tag-order  # 只跑分支模块的标签排序
python3 scripts/integration/run.py rewrite cherry conflict
python3 scripts/integration/run.py all                 # 全部常规模块与页面场景
python3 scripts/integration/run.py shots               # 生成 .tmp/shots/ 截图
python3 scripts/integration/run.py stress              # 连续切换提交与仓库压力
```

`integration.py` 也支持直接指定页面场景，或沿用 `--history`、`--write`、`--toolbar`、`--file-menu`、`--stress`、`--shots`。专项模块包括 `startup`、`menu`、`settings`、`versions`、`stash`、`stash-manager`、`media`、`editor`、`conflicts`、`merge-blocks`、`branches`、`rewrite`，均可通过 `run.py` 单独运行。性能验证保持独立：

```sh
python3 scripts/performance/diff_stress.py
python3 scripts/performance/large.py 1000000 50000
python3 scripts/performance/memory.py
python3 scripts/performance/memory.py --images
python3 scripts/performance/memory.py --cycles 30
```

集成测试直接驱动正式入口 `App.tsx`，验证工作区、历史、跨页搜索、切换与暂存区隔离。写入模式和分支测试只操作临时工作树与本地裸仓库。无头测试另有预览入口覆盖组件和窗口生命周期。

压力模式额外切换提交 100 次、仓库 20 次。`large.py` 检查历史搜索及快照末尾的文件读取，`memory.py` 在独立应用副本中采样。更多场景和结果见[性能说明](performance.md)。

`python3 scripts/integration/run.py rewrite commit_parts amend_lines single_line_commit` 在临时仓库检查部分块、单行选择、外部暂存、钩子拒绝和 Amend。提交后对照 HEAD、暂存内容、工作树和临时索引清理。

`python3 scripts/integration/run.py rewrite commit_tree retry_push reject_message` 用临时仓库验证提交范围、外部暂存、钩子拒绝以及临时裸仓库首次拒绝推送后重试。检查本地只产生一个新提交。

`python3 scripts/integration/run.py change-lists file-menu write-commit write-actions` 覆盖批量新建并移动、活动列表草稿切换、刷新、Blame、暂存切换、提交和回滚。拖入未跟踪文件和目录后刷新，核对列表归属、Git 状态与真实索引树。

`python3 scripts/integration/run.py rewrite commit_tree` 覆盖空仓库首提，随后在 Changes 查看并提交重命名、删除、二进制与新增文件。校验 HEAD 路径、最终索引树和临时文件清理。

`history-details` 还会检查检出分支、标签、包含分支的上下顺序，复制完整 SHA 和长正文展开。settings 在宽窗口验证中文历史日期列，窄窗口验证只有一个当前分支时的提交详情。

`python3 scripts/integration/run.py rewrite temp_failure` 配置临时仓库的必需 clean 过滤器拒绝新文件。核对未产生提交、文件与预先暂存的内容未变化、草稿与勾选保留、临时索引已清理。

## Changes 与提交工作流回归

以下用例均使用临时仓库，推送仅指向临时本地裸仓库。

```sh
python3 scripts/integration/run.py settings branches
python3 scripts/integration/run.py toolbar file-menu history
python3 scripts/integration/run.py rewrite workspace_cycles mode_guard message_template
python3 scripts/integration/run.py rewrite partial_lines direct_line dense direct commit_parts amend_lines single_line_commit push_parts
python3 scripts/integration/run.py rewrite commit_tree independent_commit temp_failure reject_message retry_push
python3 scripts/integration/run.py stress
```

`workspace_cycles` 在同一窗口连续 20 轮往返 Changes 和 Staging，检查每轮的草稿和选择，最后比较索引原始字节、工作区内容和提交数。`mode_guard` 在 Staging 中实际暂存文件，确认返回时不误用旧选行。

性能探针按需传入本地 macOS 应用可执行文件。下例中 `ZARS_RUNNER` 为该文件的绝对路径。

```sh
python3 scripts/performance/memory.py --runner "$ZARS_RUNNER" --sidebar 2000 --cycles 20
python3 scripts/performance/memory.py --runner "$ZARS_RUNNER" --sidebar 50000 --untracked --cycles 2
```

## 选择器与预览

使用临时仓库运行以下场景。菜单测试在临时副本中注册测试键，不修改用户的快捷键。

```sh
python3 scripts/integration/run.py menu
python3 scripts/integration/run.py history-details
python3 scripts/integration/run.py file-menu
python3 scripts/integration/run.py editor manage markdown basics guard guard-tab
python3 scripts/integration/media.py
```

菜单测试覆盖空查询、输入法组词、输入后方向键、单次 Esc、返回草稿继续编辑和保留底层 Commit。历史与文件菜单场景检查比较分支、筛选和消息搜索的取消。Markdown 场景覆盖分栏拖动、长文翻页、窄窗口、撤销重做、切换文件和只读历史版本。图片场景分别验证工作树、索引、版本比较、纯重命名、无效图片和冲突两侧。

## Windows x64 试用包手动验收

发布工作流只检查归档。在安装 NSH 的开发机上运行 `python scripts/integration/windows.py`，用临时仓库检查索引快照、独立写入、锁保护和清理，并通过当前平台的文件操作实现验证新建、重命名、复制、同名保护和状态变化拦截。Windows 还会验证扫描、目录枚举、文件大小、普通文件删除和拒绝删除目录。

以下操作在 Windows 上使用临时仓库，记录系统版本、应用版本和 Git 版本。

1. 完整解压 ZIP，保留同级 `nsh` 目录。确认终端能执行 `git --version`，启动应用后在设置的工具页检查 Git。
2. 用目录选择器和盘符路径分别打开含中文、空格的仓库，重启后从最近列表打开。变换盘符大小写和路径分隔符后再次打开，确认最近仓库没有重复条目，当前 Worktree 不允许删除。若有共享目录，再检查 UNC 路径和权限提示。
3. 用 Ctrl+K 和 Ctrl+B 打开仓库与分支选择器，检查方向键、回车和一次 Esc 关闭。检查 Ctrl+P、Ctrl+单击多选、Ctrl+Shift+[ 和 Ctrl+Shift+] 历史导航，以及窄窗口下中英文和等宽字体的显示。在界面和编辑器设置中按家族名和本地化名称搜索系统字体，确认编辑器优先展示等宽字体，分别保存后重启检查恢复。使用带 AltGr 的键盘时，确认快捷键录制不会把 AltGr 输入保存成 Ctrl+Alt。
4. 修改两个文件，只暂存一个并提交。用 `git status --short` 和 `git show --stat` 确认未暂存的修改仍在。查看文本 Diff，分别修改和暂存不同版本的 PNG，确认工作区、暂存区和历史版本显示正确，检查缩放、损坏图片和超限提示。
   - 切换到 Changelists，预览并提交一个修改块，确认剩余修改及其他文件的外部暂存内容保留。检查提交模板和仅储藏选中文件。
   - 在设置里扫描包含普通仓库、工作树和目录联接的目录。确认能打开扫描结果，跳过联接。在工具栏打开仓库和命令提示符，检查当前目录，在文件树和编辑器定位单个文件。
   - 在本地固定磁盘的临时仓库里分别回收测试文件和文件夹，从系统回收站还原，确认内容完整。共享目录、过期状态和取消操作应保留原件。
   - 用含空格、中文和方括号的文本与图片检查默认打开、选择应用、取消选择。程序、快捷方式和脚本不应提供直接打开入口。
   - 将暂存区与历史版本的二进制文件分别另存为新文件，用 `git hash-object --no-filters` 比较对象 ID。检查重名、取消、只读目录和历史媒体的临时副本。
   - 用测试远程仓库验证已有 Git Credential Manager、仅缺令牌、取消和超时。确认已保存的凭据不重复弹窗，Git Console 和应用日志中不出现口令或令牌。
5. 打开非仓库目录，检查失败提示与[应用日志](settings.md#应用日志)。复制当前日志后重启，检查上次日志是否保留。如果启动失败且没有新日志，记录系统报错和启动时间。
6. 有正式更新时检查版本和下载目标是否为 Windows x64。更新后确认能启动并重新打开最近仓库。

## 关联仓库与发布前本地检查

- `python3 scripts/integration/run.py linked` 在临时仓库验证新分支、已有分支、工作树打开和移除保护，以及带空格路径的子模块初始化、打开。子模块仅使用本地文件协议。
- `python3 scripts/integration/run.py merge-blocks merge` 在部分解决冲突后请求关窗，取消后检查手动结果仍在，再完成解决并独立验证磁盘及索引。
- `python3 scripts/performance/lifecycle.py --change-id --cycles 3` 在首次退出后切换临时包 ID。验证已有 storage.json 中的最近仓库、设置、提交说明和工作区状态。两包使用同一份源码，不能覆盖只有旧 ID 的 NSH Storage 还保留数据的情况。
- `python3 scripts/release/test_plan.py` 检查发版判断。`python3 scripts/release/rehearse.py` 在临时目录生成 macOS 临时签名包，检查架构、应用 ID、版本、权限、许可和归档，再用一次性密钥测试更新清单的发现与篡改拒绝。不使用正式密钥，不安装或发布。实际交付还需要按[发布前验收](release.md#发布前验收)复核正式产物。
