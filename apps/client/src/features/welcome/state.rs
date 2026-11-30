//! 欢迎页的 Signal 集合：仓库搜索词与 Open / Clone / Init 三段表单的输入。
//!
//! 只放属于本功能、且不跨功能的信号；最近仓库、语言与屏幕状态是会话级的，
//! 走 `SessionHandle`。

use nsh_core::prelude::*;

/// 仓库管理页的三种入口（设计板 03 的分段控件）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RepoForm {
    Open,
    Clone,
    Init,
}

/// Init 表单的附带文件（设计板 03）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct InitFiles {
    pub(crate) gitignore: bool,
    pub(crate) readme: bool,
    pub(crate) license: bool,
}

impl Default for InitFiles {
    fn default() -> Self {
        // 画板只勾选 README；.gitignore 与 LICENSE 保持未勾选。
        return Self {
            gitignore: false,
            readme: true,
            license: false,
        };
    }
}

/// Clone 表单的协议切换；只改 URL 示例，不改变克隆参数。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum CloneProtocol {
    #[default]
    Https,
    Ssh,
}

/// Clone 表单的选项（设计板 03）：分支、深度、子模块、克隆后打开。
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CloneOptions {
    pub(crate) protocol: CloneProtocol,
    pub(crate) branch: String,
    /// 0 = 完整克隆。
    pub(crate) depth: u32,
    pub(crate) recurse_submodules: bool,
    pub(crate) open_after_clone: bool,
}

impl Default for CloneOptions {
    fn default() -> Self {
        // 画板预填 main，并勾选两个复选。
        return Self {
            protocol: CloneProtocol::Https,
            branch: "main".to_string(),
            depth: 0,
            recurse_submodules: true,
            open_after_clone: true,
        };
    }
}

#[derive(Clone)]
pub(crate) struct WelcomeState {
    /// 左栏仓库搜索词。
    pub(crate) query: Signal<String>,
    /// 左栏仓库列表中由键盘上下键移动的行下标；搜索框失焦时清除。
    pub(crate) selected_repo: Signal<Option<usize>>,
    /// 克隆源地址。
    pub(crate) clone_url: Signal<String>,
    /// 克隆目标目录。
    pub(crate) clone_destination: Signal<String>,
    /// 克隆的附加选项。
    pub(crate) clone_options: Signal<CloneOptions>,
    /// 初始化时要附带的文件。
    pub(crate) init_files: Signal<InitFiles>,
    /// 初始化目标目录、仓库名与初始分支。
    pub(crate) init_path: Signal<String>,
    pub(crate) init_name: Signal<String>,
    pub(crate) init_branch: Signal<String>,
    /// Open 表单的路径与错误。
    pub(crate) open_path: Signal<String>,
    pub(crate) open_error: Signal<Option<String>>,
    /// 克隆表单的错误。
    pub(crate) clone_error: Signal<Option<String>>,
    /// 初始化表单的错误；与克隆分开，切换分段时各自清空。
    pub(crate) init_error: Signal<Option<String>>,
    /// 克隆是否进行中。
    pub(crate) cloning: Signal<bool>,
    /// 克隆进度（git 的 stderr 最后一行）。
    pub(crate) clone_progress: Signal<String>,
    /// 当前选中的入口分段。
    pub(crate) form: Signal<RepoForm>,
    /// 左栏搜索框的句柄，供 ⌘F 聚焦。
    pub(crate) search_ref: ElementRef,
    /// 当前时间（UTC 秒），每分钟刷新，供相对时间与分组使用。
    pub(crate) now: Signal<i64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clone_defaults_match_the_board() {
        let options = CloneOptions::default();
        assert_eq!(options.branch, "main");
        assert_eq!(options.depth, 0);
        assert!(options.recurse_submodules);
        assert!(options.open_after_clone);
        assert_eq!(options.protocol, CloneProtocol::Https);
    }

    #[test]
    fn init_defaults_only_check_readme() {
        let files = InitFiles::default();
        assert!(files.readme);
        assert!(!files.gitignore);
        assert!(!files.license);
    }
}
