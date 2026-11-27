//! 跨功能的系统动作：复制到剪贴板、用编辑器打开、在 Finder 中显示、用浏览器打开。
//!
//! 这些动作原先挂在 `Actions` 上、以 `Arc` 传给各页；它们只需要状态栏提示与当前
//! 语言（失败文案按语言取），因此改成显式收参的自由函数，视图直接调用。

use nsh_core::prelude::*;

/// 复制文本到剪贴板：空文本或失败都提示（原 `Actions::copy_text`）。
pub(crate) fn copy_text(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    text: String,
) {
    let language_now = language.get_untracked();
    crate::interactions::copy(
        notice,
        text,
        crate::i18n::t(language_now.as_str(), "toast.copied"),
        crate::i18n::t(language_now.as_str(), "toast.copyFailed"),
    );
}

/// 用当前设置的编辑器打开工作区文件。
pub(crate) fn open_editor(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    settings: Signal<store::Settings>,
    path: String,
) {
    let editor = settings.with_untracked(|settings| settings.external_editor.clone());
    let failed = crate::i18n::t(language.get_untracked().as_str(), "toast.openFailed");
    if let Some(command) = editor_command(&editor, &path) {
        launch(notice, failed, command);
    } else {
        crate::interactions::open_in_editor(notice, path, failed);
    }
}

fn editor_command(editor: &str, path: &str) -> Option<std::process::Command> {
    let bundle = match editor {
        "vscode" => "com.microsoft.VSCode",
        "cursor" => "com.todesktop.230313mzl4w4u92",
        "zed" => "dev.zed.Zed",
        "terminal" => {
            let mut command = std::process::Command::new("/usr/bin/osascript");
            command.args([
                "-e",
                "on run argv",
                "-e",
                "set filePath to quoted form of (item 1 of argv)",
                "-e",
                "tell application id \"com.apple.Terminal\"",
                "-e",
                "activate",
                "-e",
                "do script \"/usr/bin/vi -- \" & filePath",
                "-e",
                "end tell",
                "-e",
                "end run",
                path,
            ]);
            return Some(command);
        }
        _ => return None,
    };
    Some(open_bundle(bundle, path))
}

pub(crate) fn open_terminal(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    preference: &str,
    path: &str,
) {
    let bundle = match preference {
        "iterm" => "com.googlecode.iterm2",
        "warp" => "dev.warp.Warp-Stable",
        _ => "com.apple.Terminal",
    };
    let failed = crate::i18n::t(language.get_untracked().as_str(), "toast.openFailed");
    launch(notice, failed, open_bundle(bundle, path));
}

fn open_bundle(bundle: &str, path: &str) -> std::process::Command {
    let mut command = std::process::Command::new("/usr/bin/open");
    command.args(["-b", bundle, "--", path]);
    command
}

fn launch(notice: Signal<Option<String>>, failed: String, mut command: std::process::Command) {
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = command.output();
        let _ = sender.send(result);
    });
    spawn(async move {
        loop {
            match receiver.try_recv() {
                Ok(Ok(output)) if output.status.success() => break,
                Ok(Ok(output)) => {
                    let detail = String::from_utf8_lossy(&output.stderr);
                    let detail = detail.lines().find(|line| !line.trim().is_empty());
                    crate::interactions::notify(
                        notice,
                        detail.map_or(failed.clone(), |line| format!("{failed}: {line}")),
                    );
                    break;
                }
                Ok(Err(error)) => {
                    crate::interactions::notify(notice, format!("{failed}: {error}"));
                    break;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {
                    timer(std::time::Duration::from_millis(50)).await
                }
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    crate::interactions::notify(notice, failed);
                    break;
                }
            }
        }
    });
}

/// 在 Finder 中显示路径；失败提示（原 `Actions::reveal_path`）。
pub(crate) fn reveal_path(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    path: String,
) {
    let language_now = language.get_untracked();
    crate::interactions::reveal(
        notice,
        path,
        crate::i18n::t(language_now.as_str(), "toast.revealFailed"),
    );
}

/// 用浏览器打开链接；失败提示（原 `Actions::open_browser`）。
pub(crate) fn open_browser(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    url: String,
) {
    let language_now = language.get_untracked();
    crate::interactions::open_browser(
        notice,
        url,
        crate::i18n::t(language_now.as_str(), "toast.browserFailed"),
    );
}
