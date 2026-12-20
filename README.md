# GitUI

macOS 原生 Git 客户端重写分支。正式入口在 [apps/desktop](apps/desktop/README.md)，采用 NSH 0.10.1 和纯 TSX。支持浏览分支图和提交快照、筛选与比较历史、管理 Changelists、按文件提交、Amend、分支管理、远程同步、合并、Cherry-pick、Squash、交互变基、逐块解决冲突、管理储藏和编辑工作区文件。

在 History 单选提交后，左侧 Commit 面板可切换「查看完整仓库」（⌘4），浏览该次提交下的所有文件。右键可比较工作区或其他版本、逐行追溯作者，也可预览并确认恢复已跟踪的文本文件。详见[工作台操作](apps/desktop/README.md#浏览仓库)。

[应用设置](apps/desktop/SETTINGS_DESIGN.md)（默认 ⌘,）支持外观与本机字体、快捷键、编辑器与差异预览、仓库扫描、Git 和 hooks 工具、提交与同步偏好、历史加载上限及 NSH 原生更新。顶部已移除分支旁的哈希和复制按钮。冲突状态行集中显示冲突数量与处理入口，解决后显示继续操作。

[冲突与储藏](apps/desktop/CONFLICT_DESIGN.md) · [原生编辑与显示设置](apps/desktop/EDITOR_DESIGN.md) · [差异与预览限制](apps/desktop/DIFF_DESIGN.md) · [性能回归](apps/desktop/PERFORMANCE.md)

```sh
cd apps/desktop
nsh run
```

在仓库根目录执行 `tools/check-ui.sh` 检查类型、运行测试并构建。原生验证使用 `tools/check-ui.sh --target macos`。Git 进程、文件和打包验证见 [Phase 0](apps/phase0/README.md)。

[原客户端能力](docs/reference/rust-client.md)、[原开发说明](docs/reference/client-notes.md)和 [产品文档](docs/README.md)供核对旧行为。旧版源码、相关测试和原始相对链接可在 develop 的 d00b036 查看。
