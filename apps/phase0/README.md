# macOS 纯 TSX 技术验证

在仓库根目录运行 `python3 apps/phase0/fixture.py`。需要 Apple Git、Python 3.9+ 和 Apple Silicon Homebrew 安装的 NSH 0.10.1。首次使用需联网获取锁定的 nsh-ui-sdk 和 TypeScript 检查器。不要并发运行，脚本会生成和清理本目录的 nsh.json 与 fixture.ts。

脚本在一次性目录创建仓库，用系统 PATH 隔离 Rust 和 Node，依次做类型检查、macOS 原生测试、Release 构建、预编译宿主打包及本地签名验证。无头环境不能启动 Git。加 `--launch` 会再通过 Launch Services 打开应用，看到报告后用 ⌘Q 退出以完成校验。产物只在本次临时目录存在时可用。应用不连接远端，SSH 只检查 Hook 能否看到 Agent 套接字。

- App.test.tsx 验证 SDK Tabs 切换、动画回调、剪贴板、跨两个 Text 拖选和显式绑定的 ⌘C。
- probe.ts 使用真实 Git。stdout 的二进制用例预期检测到有损解码，再用 unpack-file 和文件读取逐字节验证。临时文件随探针目录一起回收，产品中应按操作及时清理。
- 本目录独立于 Rust 客户端。测试固定临时目录权限，不验证任意用户仓库授权、真实 SSH 鉴权、生产签名或公证。
