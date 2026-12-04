# AGENTS.md

会话开始先按全局规范读取共享规则入口；本文件只补充本仓库的事实、边界与验证方式，细节以 README 为准。

## 文档入口

- [README.md](README.md)：项目定位、当前能力、环境、运行、验证与已知限制。
- [apps/client/README.md](apps/client/README.md)：客户端结构、`ui` 层规则、存储、测试与改名点。
- crate README：[domain](crates/domain/README.md)、[git](crates/git/README.md)、[store](crates/store/README.md)、[agent](crates/agent/README.md)。
- 文档在 [docs/](docs/README.md)，按主题分目录：[docs/design/](docs/design/README.md)（视觉语言、token 契约、组件层、偏离清单）、[docs/pages/](docs/pages/README.md)（逐页版式、状态与按钮）与 [docs/development/](docs/development/README.md)（页面分层、交互状态、生命周期与验收门槛）；[archive/2026-11-15-docs/](archive/2026-11-15-docs/) 已冻结，只作历史参考，不代表当前实现。

## 项目事实

- 原生 Git 客户端，Rust + NSH 0.8.0；当前只实现 macOS 端（AppKit），其他平台不展开。
- 根目录是 Cargo workspace（`Cargo.toml` 的 `members` = 四个 crate + `apps/client`），共用一份 `Cargo.lock` 与一个 `target/`。**crate 边界仍然独立**：`domain` / `git` / `store` / `agent` 是库，`apps/client` 是应用 crate（NSH 原生宿主与独立 AskPass helper）；不要把逻辑搬进 `apps/client` 之外的地方，也不要把四个 crate 合成一个。依赖方向只有 `git → domain` 和四个 crate → `apps/client`；不要引入反向边。
- 应用显示名称由 `apps/client/nsh.json` 的 `name` 统一定义；代码和打包脚本读取该字段。
- 设计稿在 `designs/graft-git`，由 design 单独维护。页面以 NSH 原生组件为基础，尽量采用平台原生样式；生产页面使用 NSH TSX 与 QuickJS，并通过 Rust 原生模块调用客户端能力；不以 HTML 或 WebView 承载应用页面。
- `fixtures/gen-repo.sh` 默认把测试仓库与 bare 远程写入 `.tmp/`；该目录已被 `.gitignore` 排除，不要提交生成物。
- 应用数据默认在 `~/.config/gitui`；开发工具缓存写 `tmp/`（已忽略），截图写 `files.local/`（已忽略）。

## 修改约定

- 先读对应 README；稳定的行为、契约或配置变化要同步更新最近的文档。
- 修改 Rust 代码后必须运行 `cargo fmt --all`，格式化整个 workspace。
- 页面改动遵守 [页面开发规范](docs/development/page-development.md) 与[验收门槛](docs/development/verification.md)。
- TSX 类型检查使用 `nsh check`，TSX 界面测试使用 `nsh test`；NSH 管理生成的 `.nsh/types`。
- UI 改动遵守 `src/ui` 层规则：已迁移的页面文件不直接引用 `nsh_base`，不写字号字面量或十六进制颜色；字号取 `ui` 刻度，颜色取 `design`。
- 截图写入 `files.local/shots/`；`files.local/` 已被 `.gitignore` 排除，截图不提交。
- 不修改 `designs/` 与 `archive/`，除非用户明确要求。
- 代码文件头注释可能滞后：`apps/client/src/lib.rs`、`apps/client/src/shell/mod.rs` 仍描述早期阶段；`apps/client/src/design/metrics.rs` 仍引用 `tests/geometry.rs` 与已归档的计划。以代码行为和当前 README 为准。
- 已知限制以根 README 为准：凭据流程、交互式 rebase、Git 路径设置、diff 的 fold/whitespace、Agent 自动化档位等不要当成已实现能力。

## 验证

```sh
cargo fmt --all
cargo test
(cd apps/client && nsh check)
tools/check-ui.sh
python3 tools/design/tokens.py
```

- 测试需要 PATH 中有 `git`；`crates/git` 还用本机 bare 远程验证 fetch/pull/push，不依赖网络。
- 改 UI 必须运行 `tools/check-ui.sh`；改 `fixtures/gen-repo.sh` 后至少运行 `bash -n`，并在 `.tmp/` 下实际生成一次。
- 需要人工查看界面时才运行 `cd apps/client && scripts/run-macos.sh`；脚本会构建 AskPass helper 并启动 NSH 宿主。不要为了验证文档或测试自动启动应用。可用 `APP_HOME=/tmp/app-home` 隔离应用数据。
- 需要截图验收时运行 `tools/shots.sh <名字>`；产物在 `files.local/shots/`（已忽略），不要提交。

## 提交

- 未获得明确授权不提交、不推送。提交信息使用 Conventional Commits，类型用英文，标题与正文用中文。
