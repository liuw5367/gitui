# 第三方软件声明

Zars 的项目许可仅适用于项目自身的代码和文档。下列组件保留各自的版权与许可。

## Native Shell (NSH)

Copyright 2026 Longbridge <https://longbridge.com>

应用使用 NSH 原生宿主与基础控件。[上游项目](https://github.com/longbridge/nsh) · [Apache License 2.0 及版权声明](licenses/NSH-APACHE-2.0.txt)

## nsh-ui

Copyright 2026 Longbridge

[官方组件库](https://github.com/native-shell/nsh-ui) · [Apache License 2.0](licenses/NSH-APACHE-2.0.txt)

## Lucide 与 Feather

Zars 使用 Lucide 图标，包含源自 Feather 的图标。[Lucide](https://lucide.dev/) · [ISC 和 MIT 许可、版权声明及图标清单](src/ui/LUCIDE-LICENSE)

## 内嵌终端

- [portable-pty](https://github.com/wezterm/wezterm/tree/main/pty) 提供系统伪终端接口。[MIT 许可与版权声明](licenses/portable-pty-MIT.txt)
- [async-channel](https://github.com/smol-rs/async-channel) 传递终端输出。[MIT 许可](licenses/async-channel-MIT.txt)
- [encoding_rs](https://github.com/hsivonen/encoding_rs) 处理流式 UTF-8 解码。[版权声明、MIT 和 WHATWG 许可](licenses/encoding_rs.txt)

## 发行范围

以上为应用直接使用的宿主、界面 SDK、终端依赖和图标。Git、Node.js 和 npx 由用户环境提供。开发时使用的格式化工具和提交钩子不随客户端分发。
