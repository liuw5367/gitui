# AGENTS.md

会话开始先读 ~/Documents/develop/agent/docs/rules.md 并按任务加载共享规则。
先读 README.md 和 apps/desktop/README.md，稳定行为与配置变化同步文档。

- apps/desktop 是 macOS 原生 TSX 应用。保持无应用层 Rust、Node 运行时和 WebView。apps/phase0 是独立技术验证。
- 组件与主题优先复用，兼顾 macOS 15、系统明暗模式、窄窗口和键盘。内容区支持文本选择。组件改动同步核对 Gallery。
- docs/ 下旧资料仅供产品参考。不修改 designs/ 和 archive/，除非用户明确要求。
- UI 改动运行 tools/check-ui.sh；原生交互用 tools/check-ui.sh --target macos。截图只放 files.local/shots/。测试 Git 写操作使用临时仓库。
- fixtures/gen-repo.sh 改动需 bash -n 和 .tmp/ 实际生成验证。
- 按用户授权分步提交，使用 Conventional Commits 英文类型与中文说明。未经明确授权不推送。
