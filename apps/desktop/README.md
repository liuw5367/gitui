# GitUI Desktop

macOS 原生 TSX 入口，使用 Apple Silicon Homebrew NSH 0.10.1。进入本目录运行 `nsh run`。使用 `sh verify.sh` 在系统 PATH 下检查、测试并构建。不依赖 Cargo 或 Node。

交互使用 nsh-ui-sdk 0.16.0，版本由 nsh.lock 固定。nsh-icon-lucide 0.2.5 的原生模块要求 Cargo，因此从它的 tsx/index.ts 按名称选取 Lucide 1.43.0 SVG 常量，通过 NSH Image 绘制。图标和许可位于 src/ui，增补时保持来源版本一致。
