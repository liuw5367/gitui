# AGENTS.md

先读 README.md；改动稳定行为或配置时同步相关文档。

- 仓库根目录是 macOS 原生 TSX 应用入口。仅 ext/zars-pty 允许用 Rust 连接系统伪终端，其余应用逻辑保持 TSX，不引入 Node 运行时和 WebView。
- 界面改动先读 [桌面组件设计](docs/components.md)，保持 macOS Native Pro 风格。基础控件优先使用 nsh-ui 官方变体和尺寸，保留默认样式。全局视觉调整优先修改 `theme.json`。
- 兼顾 macOS 15、系统明暗模式、窄窗口和键盘。内容区支持文本选择。组件改动同步核对 Gallery。
- 简单样式、间距和菜单顺序调整可仅做静态检查。其他 UI 改动按风险运行 sh scripts/check-ui.sh，需验证原生交互时用 sh scripts/check-ui.sh --target macos。测试截图放 .tmp/shots/，README 展示截图放 screenshots/。测试 Git 写操作使用临时仓库。
- 本地 macOS 打包按 [打包文档](docs/release.md) 保留 Rust 工具链，官方 nsh-ui 组件需要编译进宿主。
- scripts/fixtures/gen-repo.sh 改动需 bash -n 和 .tmp/ 实际生成验证。
