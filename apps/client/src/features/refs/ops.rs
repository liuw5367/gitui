//! 引用的操作：分支/标签/远程/贮藏的写路径与工作区是否干净的判断。

use crate::app::ops::refresh_refs;
use crate::app::session::{Tab, entered_conflict, reconcile_after_history_write};
use crate::features::changes::ops::{load_change_diff, refresh_changes};
use git::Repo;

/// 工作区是否不干净（有暂存或未暂存的改动）。
pub(crate) fn is_dirty(tab: &Tab) -> bool {
    return !tab.status.is_empty();
}

/// Checkout and optional stash restoration run as one write before History is read.
pub(crate) fn checkout_branch_git(
    tab: &mut Tab,
    branch: &str,
    stash: bool,
) -> Result<bool, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let stash_oid = if stash {
        let previous = repo.refs().map_err(|error| error.detail())?.stashes;
        repo.stash_push_with("", true)
            .map_err(|error| error.detail())?;
        let stashes = repo.refs().map_err(|error| error.detail())?.stashes;
        let created = stashes
            .first()
            .filter(|_| stashes.len() > previous.len())
            .ok_or_else(|| "Git did not create a stash; branch switch was canceled.".to_string())?;
        Some(created.oid.clone())
    } else {
        None
    };
    repo.checkout_branch(branch)
        .map_err(|error| error.detail())?;
    if let Some(oid) = stash_oid {
        if !pop_stash_by_oid_inner(tab, &oid)? {
            return Err(
                "The stash created for this branch switch is no longer available.".to_string(),
            );
        }
    }

    Ok(stash && tab.operation == git::Operation::None && !tab.conflicts.is_empty())
}

#[cfg(test)]
fn checkout_branch_with(tab: &mut Tab, branch: &str, stash: bool) -> Result<bool, String> {
    let input = crate::app::session::RefreshInput::from_tab(tab);
    let result = checkout_branch_git(tab, branch, stash);
    let snapshot = crate::app::session::read_refresh_snapshot(&input, crate::Mode::History)?;
    crate::app::session::apply_refresh_snapshot(tab, snapshot);
    result
}

/// 删除本地分支；失败（例如未合并或当前分支）时把原因写进错误。
pub(crate) fn delete_branch(tab: &mut Tab, branch: &str) {
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            tab.error = Some(error.detail());
            return;
        }
    };
    match repo.delete_branch(branch) {
        Ok(()) => {
            tab.error = crate::app::session::refresh_history_and_refs(tab).err();
        }
        Err(error) => tab.error = Some(error.detail()),
    }
}

/// 从引用新建并切换到本地分支。
pub(crate) fn checkout_new_branch(tab: &mut Tab, name: &str, from: &str) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.checkout_new_branch(name, from)
        .map_err(|error| error.detail())?;
    let filter = tab.filter.clone();
    let mut refreshed = crate::app::session::load_tab_with_executable(
        tab.path.as_str(),
        &filter,
        &tab.git_executable,
    );
    tab.branch = refreshed.branch;
    tab.refs = std::mem::take(&mut refreshed.data.refs);
    tab.commits = std::mem::take(&mut refreshed.data.commits);
    tab.selected = refreshed.selected;
    tab.error = None;
    return Ok(());
}

/// 游离头时回到默认分支（本地没有就用远端同名分支建一个）。
pub(crate) fn checkout_default_branch(tab: &mut Tab) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let branches = repo.refs().map_err(|error| error.detail())?.branches;
    let target = if branches.iter().any(|branch| branch.name == "main") {
        "main".to_string()
    } else if branches.iter().any(|branch| branch.name == "master") {
        "master".to_string()
    } else {
        return Err("branch.noReturnBranch".to_string());
    };
    repo.checkout_branch(target.as_str())
        .map_err(|error| error.detail())?;
    let filter = tab.filter.clone();
    let mut refreshed = crate::app::session::load_tab_with_executable(
        tab.path.as_str(),
        &filter,
        &tab.git_executable,
    );
    tab.commits = std::mem::take(&mut refreshed.data.commits);
    tab.head = refreshed.head;
    tab.branch = refreshed.branch;
    tab.refs = std::mem::take(&mut refreshed.data.refs);
    tab.status = std::mem::take(&mut refreshed.data.status);
    tab.changes = std::mem::take(&mut refreshed.data.changes);
    tab.conflicts = std::mem::take(&mut refreshed.data.conflicts);
    tab.operation = refreshed.operation;
    return Ok(());
}

pub(crate) fn merge_reference(
    tab: &mut Tab,
    reference: &str,
    defer_history: bool,
) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let previous = repo.operation();
    let result = repo.merge(reference);
    reconcile_after_history_write(tab, defer_history)?;
    match result {
        Ok(_) => Ok(()),
        Err(_) if entered_conflict(tab, previous, git::Operation::Merge) => Ok(()),
        Err(error) => Err(error.detail()),
    }
}

/// 把当前分支变基到指定分支，并刷新 Git 实际留下的状态。
pub(crate) fn rebase_reference(
    tab: &mut Tab,
    reference: &str,
    defer_history: bool,
) -> Result<bool, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let previous = repo.operation();
    let result = repo.rebase_onto(reference);
    reconcile_after_history_write(tab, defer_history)?;
    match result {
        Ok(_) => Ok(false),
        Err(_) if entered_conflict(tab, previous, git::Operation::Rebase) => Ok(true),
        Err(error) => Err(error.detail()),
    }
}

/// 按贮藏 OID 应用、弹出或删除，避免 `stash@{n}` 重排后指向另一条记录。
pub(crate) fn apply_stash_by_oid(tab: &mut Tab, oid: &str) -> Result<bool, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    if !repo
        .refs()
        .map_err(|error| error.detail())?
        .stashes
        .iter()
        .any(|stash| stash.oid == oid)
    {
        return Ok(false);
    }
    apply_stash_and_refresh(tab, &repo, oid)?;
    return Ok(true);
}

pub(crate) fn pop_stash_by_oid(
    tab: &mut Tab,
    oid: &str,
    defer_history: bool,
) -> Result<bool, String> {
    let result = pop_stash_by_oid_inner(tab, oid)?;
    if result && !defer_history {
        crate::app::session::refresh_history_and_refs(tab)?;
    }
    Ok(result)
}

fn pop_stash_by_oid_inner(tab: &mut Tab, oid: &str) -> Result<bool, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    if !repo
        .refs()
        .map_err(|error| error.detail())?
        .stashes
        .iter()
        .any(|stash| stash.oid == oid)
    {
        return Ok(false);
    }
    if apply_stash_and_refresh(tab, &repo, oid)? {
        return Ok(true);
    }
    let reference = repo
        .refs()
        .map_err(|error| error.detail())?
        .stashes
        .into_iter()
        .find(|stash| stash.oid == oid)
        .map(|stash| stash.reference)
        .ok_or_else(|| {
            "The stash was applied, but its entry changed before it could be removed.".to_string()
        })?;
    repo.stash_drop(reference.as_str())
        .map_err(|error| error.detail())?;
    refresh_refs(tab, &repo);
    refresh_changes(tab);
    tab.stash_diff = None;
    return Ok(true);
}

pub(crate) fn drop_stash_by_oid(
    tab: &mut Tab,
    oid: &str,
    defer_history: bool,
) -> Result<bool, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let Some(reference) = repo
        .refs()
        .map_err(|error| error.detail())?
        .stashes
        .into_iter()
        .find(|stash| stash.oid == oid)
        .map(|stash| stash.reference)
    else {
        return Ok(false);
    };
    repo.stash_drop(reference.as_str())
        .map_err(|error| error.detail())?;
    if defer_history {
        refresh_refs(tab, &repo);
        tab.history_dirty = true;
    } else {
        crate::app::session::refresh_history_and_refs(tab)?;
    }
    tab.stash_diff = None;
    return Ok(true);
}

pub(crate) fn show_stash_diff(
    tab: &Tab,
    oid: &str,
    ignore_whitespace: bool,
) -> Result<Option<crate::app::session::StashDiff>, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let Some(stash) = repo
        .refs()
        .map_err(|error| error.detail())?
        .stashes
        .into_iter()
        .find(|stash| stash.oid == oid)
    else {
        return Ok(None);
    };
    let patch = repo
        .stash_show_patch_with_whitespace(oid, true, ignore_whitespace)
        .map_err(|error| error.detail())?;
    return Ok(Some(crate::app::session::StashDiff {
        oid: oid.to_string(),
        label: format!("{} · {}", stash.reference, stash.summary),
        patch: patch.into(),
    }));
}

/// 应用贮藏但保留条目。
pub(crate) fn apply_stash(tab: &mut Tab, reference: &str) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    apply_stash_and_refresh(tab, &repo, reference)?;
    return Ok(());
}

/// 弹出贮藏：取出并删除条目。
pub(crate) fn pop_stash(tab: &mut Tab, reference: &str) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    // `git stash pop` 只取最近一条；指定引用时用 `apply` + `drop` 组合，语义一致。
    if apply_stash_and_refresh(tab, &repo, reference)? {
        return Ok(());
    }
    repo.stash_drop(reference).map_err(|error| error.detail())?;
    tab.refs = repo.refs().unwrap_or_default();
    return Ok(());
}

/// Git 将 stash 冲突作为普通 unmerged 文件返回，不建立 merge/rebase 操作标记。
/// 即使命令以冲突退出，也先刷新 Changes，让用户能用逐文件操作解决它。
fn apply_stash_and_refresh(tab: &mut Tab, repo: &Repo, reference: &str) -> Result<bool, String> {
    let had_conflicts = !repo.conflicts().map_err(|error| error.detail())?.is_empty();
    let result = repo.stash_apply(reference);
    tab.refs = repo.refs().unwrap_or_default();
    refresh_changes(tab);
    tab.stash_diff = None;
    match result {
        Ok(()) => Ok(false),
        Err(_)
            if !had_conflicts
                && tab.operation == git::Operation::None
                && !tab.conflicts.is_empty() =>
        {
            Ok(true)
        }
        Err(error) => Err(error.detail()),
    }
}

/// 清掉仓库级身份，回到全局配置。
pub(crate) fn clear_identity(tab: &Tab) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.config_unset("user.name")
        .map_err(|error| error.detail())?;
    repo.config_unset("user.email")
        .map_err(|error| error.detail())?;
    return Ok(());
}

/// 移除远程。
pub(crate) fn drop_remote(tab: &mut Tab, name: &str) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.remove_remote(name).map_err(|error| error.detail())?;
    refresh_refs(tab, &repo);
    return Ok(());
}

/// 初始化/更新子模块，并刷新父仓库状态，即使 Git 在部分更新后返回失败。
pub(crate) fn update_submodule(
    tab: &mut Tab,
    path: &str,
    latest: bool,
) -> Result<(), domain::GitError> {
    let repo = tab.open_repo()?;
    let result = repo.update_submodule(path, latest);
    refresh_refs(tab, &repo);
    refresh_changes(tab);
    return result;
}

/// 把 `.gitmodules` 地址同步到本地配置，并刷新父仓库状态。
pub(crate) fn sync_submodule(tab: &mut Tab, path: &str) -> Result<(), domain::GitError> {
    let repo = tab.open_repo()?;
    let result = repo.sync_submodule(path);
    refresh_refs(tab, &repo);
    refresh_changes(tab);
    return result;
}

/// 按 Git 安全规则移除子模块；删除会暂存父仓库的 gitlink 与 `.gitmodules`。
pub(crate) fn remove_submodule(tab: &mut Tab, path: &str) -> Result<(), domain::GitError> {
    let repo = tab.open_repo()?;
    let result = repo.remove_submodule(path);
    refresh_refs(tab, &repo);
    refresh_changes(tab);
    return result;
}

/// 暂存父仓库中的 gitlink 变更，并返回当前全部已暂存路径供提交确认使用。
pub(crate) fn stage_submodule_change(
    tab: &mut Tab,
    path: &str,
) -> Result<Option<Vec<String>>, domain::GitError> {
    let repo = tab.open_repo()?;
    let module = repo
        .refs()?
        .submodules
        .into_iter()
        .find(|module| module.path == path)
        .ok_or_else(|| submodule_error("The submodule registration changed."))?;
    if !module.initialized {
        return Err(submodule_error("The submodule is not initialized."));
    }
    if module.current_oid.is_none() {
        return Err(submodule_error(
            "The current submodule commit could not be read.",
        ));
    }
    if module.current_oid == module.index_oid {
        return Ok(None);
    }
    repo.stage(&[path.to_string()])?;
    refresh_refs(tab, &repo);
    refresh_changes(tab);
    if let Some(index) = tab.changes.iter().position(|change| change.path == path) {
        tab.selected_change = Some(index);
        load_change_diff(tab, index);
    }
    let staged = repo
        .status()?
        .into_iter()
        .filter(|entry| entry.is_staged())
        .map(|entry| entry.path)
        .collect();
    return Ok(Some(staged));
}

fn submodule_error(detail: &str) -> domain::GitError {
    return domain::GitError::CommandFailed {
        program: "git".to_string(),
        args: "submodule".to_string(),
        code: None,
        detail: detail.to_string(),
    };
}

pub(crate) fn pull_remote_branch(
    tab: &mut Tab,
    remote: &str,
    branch: &str,
) -> Result<String, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let result = repo
        .pull_remote_branch(remote, branch)
        .map_err(|error| error.detail());
    refresh_changes(tab);
    crate::app::session::refresh_repo_metadata(tab)?;
    tab.error = None;
    return result;
}

pub(crate) fn delete_remote_branch(
    tab: &mut Tab,
    remote: &str,
    branch: &str,
) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.delete_remote_branch(remote, branch)
        .map_err(|error| error.detail())?;
    let fetch_result = repo.fetch(remote).map_err(|error| error.detail());
    refresh_refs(tab, &repo);
    fetch_result.map(|_| ())
}

/// Create a linked worktree and refresh the parent tab's references.
pub(crate) fn create_worktree(
    tab: &mut Tab,
    path: &str,
    branch: &str,
    start_point: Option<&str>,
) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.add_worktree(path, branch, start_point)
        .map_err(|error| error.detail())?;
    refresh_refs(tab, &repo);
    tab.error = None;
    return Ok(());
}

pub(crate) fn remove_worktree(tab: &mut Tab, path: &str) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.remove_worktree(path).map_err(|error| error.detail())?;
    refresh_refs(tab, &repo);
    tab.error = None;
    return Ok(());
}

pub(crate) fn prune_worktrees(tab: &mut Tab) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.prune_worktrees().map_err(|error| error.detail())?;
    refresh_refs(tab, &repo);
    tab.error = None;
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::session::load_tab;
    use crate::features::search::ops::{add_remote, edit_remote, rename_branch, stash_changes};
    use crate::test_support::TempRepo;
    use git::LogFilter;

    #[test]
    fn detached_head_can_return_to_the_default_branch() {
        let repo = TempRepo::new("detached");
        let path = repo.path.display().to_string();
        std::fs::write(repo.path.join("b.txt"), "x\n").expect("write");
        for args in [vec!["add", "-A"], vec!["commit", "-q", "-m", "second"]] {
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo.path)
                .args(&args)
                .status()
                .expect("git");
            assert!(status.success(), "git {args:?}");
        }

        let tab = load_tab(&path, &LogFilter::default());
        let target = tab.commits[1].sha.clone();
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&repo.path)
            .args(["checkout", "-q", target.as_str()])
            .status()
            .expect("git");
        assert!(status.success());

        let mut tab = load_tab(&path, &LogFilter::default());
        assert!(
            matches!(tab.head, git::HeadState::Detached { .. }),
            "检出提交后应是游离头：{:?}",
            tab.head
        );

        checkout_default_branch(&mut tab).expect("back to main");
        assert_eq!(tab.head, git::HeadState::Branch("main".to_string()));
    }

    #[test]
    fn refs_actions_rename_branch_and_apply_stash() {
        let repo = TempRepo::new("refs-actions");
        let path = repo.path.display().to_string();

        // 贮藏：改动先藏起来，列表里有条目；应用后改动回来且条目还在。
        std::fs::write(repo.path.join("a.txt"), "stashed\n").expect("write");
        let mut tab = load_tab(&path, &LogFilter::default());
        stash_changes(&mut tab, "wip", true).expect("stash");
        assert_eq!(tab.refs.stashes.len(), 1);
        let reference = tab.refs.stashes[0].reference.clone();

        apply_stash(&mut tab, reference.as_str()).expect("apply");
        assert_eq!(
            std::fs::read_to_string(repo.path.join("a.txt")).expect("read"),
            "stashed\n"
        );
        assert_eq!(tab.refs.stashes.len(), 1, "apply 不删除条目");

        // 先把工作区复原，否则再应用会与本地改动冲突。
        std::fs::write(repo.path.join("a.txt"), "one\n").expect("restore");

        // 弹出：条目消失。
        pop_stash(&mut tab, reference.as_str()).expect("pop");
        assert!(tab.refs.stashes.is_empty(), "pop 删除条目");

        // 重命名分支：引用列表与当前分支名一起变。
        rename_branch(&mut tab, "main", "renamed").expect("rename");
        assert_eq!(tab.branch, "renamed");
        assert!(
            tab.refs
                .branches
                .iter()
                .any(|branch| branch.name == "renamed")
        );

        // 远端 URL 列表与编辑。
        add_remote(&mut tab, "origin", "https://example.com/a.git").expect("add remote");
        assert!(tab.remote_urls.iter().any(|(name, _)| name == "origin"));
        edit_remote(&mut tab, "origin", "git@example.com:b.git").expect("edit remote");
        assert!(
            tab.remote_urls
                .iter()
                .any(|(_, url)| url == "git@example.com:b.git")
        );
    }

    #[test]
    fn stash_apply_and_pop_conflicts_remain_in_changes_without_operation_state() {
        let repo = TempRepo::new("stash-conflict");
        let path = repo.path.display().to_string();
        let run = |args: &[&str]| {
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo.path)
                .args(args)
                .status()
                .expect("git");
            return status.success();
        };
        let mut tab = load_tab(&path, &LogFilter::default());

        std::fs::write(repo.path.join("a.txt"), "stash change\n").expect("stash edit");
        stash_changes(&mut tab, "conflicting", true).expect("stash changes");
        let stash_oid = tab.refs.stashes[0].oid.clone();
        std::fs::write(repo.path.join("a.txt"), "main change\n").expect("main edit");
        assert!(run(&["commit", "-q", "-am", "main change"]));

        assert!(apply_stash_by_oid(&mut tab, stash_oid.as_str()).expect("apply conflicting stash"));
        assert_eq!(tab.operation, git::Operation::None);
        assert_eq!(tab.conflicts, vec!["a.txt".to_string()]);
        assert_eq!(tab.refs.stashes.len(), 1, "apply 保留 stash 条目");

        Repo::open(&path)
            .expect("open repo")
            .resolve_with("a.txt", true)
            .expect("resolve current side");
        refresh_changes(&mut tab);
        assert!(tab.conflicts.is_empty());

        assert!(
            pop_stash_by_oid(&mut tab, stash_oid.as_str(), false).expect("pop conflicting stash")
        );
        assert_eq!(tab.operation, git::Operation::None);
        assert_eq!(tab.conflicts, vec!["a.txt".to_string()]);
        assert_eq!(tab.refs.stashes.len(), 1, "冲突时 pop 不删除 stash");
    }

    #[test]
    fn stash_actions_by_oid_keep_the_original_target_after_stack_reorders() {
        let repo = TempRepo::new("stash-oid");
        let path = repo.path.display().to_string();
        let mut tab = load_tab(&path, &LogFilter::default());

        std::fs::write(repo.path.join("a.txt"), "first stash\n").expect("first change");
        stash_changes(&mut tab, "first", true).expect("first stash");
        let first_oid = tab.refs.stashes[0].oid.clone();

        std::fs::write(repo.path.join("a.txt"), "second stash\n").expect("second change");
        stash_changes(&mut tab, "second", true).expect("second stash");
        let second_oid = tab.refs.stashes[0].oid.clone();
        assert_ne!(first_oid, second_oid);

        let stash_diff = show_stash_diff(&tab, first_oid.as_str(), false)
            .expect("stash diff query")
            .expect("first stash still listed");
        assert!(stash_diff.label.contains("first"));
        assert!(stash_diff.patch.raw.contains("first stash"));

        assert!(apply_stash_by_oid(&mut tab, first_oid.as_str()).expect("apply by oid"));
        assert_eq!(
            std::fs::read_to_string(repo.path.join("a.txt")).expect("read applied"),
            "first stash\n"
        );
        std::fs::write(repo.path.join("a.txt"), "one\n").expect("restore base");

        assert!(pop_stash_by_oid(&mut tab, first_oid.as_str(), false).expect("pop by oid"));
        assert_eq!(
            std::fs::read_to_string(repo.path.join("a.txt")).expect("read popped"),
            "first stash\n"
        );
        assert!(tab.refs.stashes.iter().any(|stash| stash.oid == second_oid));
        assert!(!tab.refs.stashes.iter().any(|stash| stash.oid == first_oid));
        assert!(drop_stash_by_oid(&mut tab, second_oid.as_str(), false).expect("drop by oid"));
        assert!(tab.refs.stashes.is_empty());
    }

    #[test]
    fn checkout_switches_branch_and_refreshes_history() {
        let repo = TempRepo::new("checkout");
        let path = repo.path.display().to_string();
        let run = |args: &[&str]| {
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo.path)
                .args(args)
                .status()
                .expect("git");
            assert!(status.success(), "git {:?}", args);
        };
        run(&["branch", "feature"]);
        let mut tab = load_tab(&path, &LogFilter::default());
        assert_eq!(tab.branch, "main");

        let commits = tab.commits.clone();
        checkout_branch_with(&mut tab, "feature", false).expect("checkout");
        assert_eq!(tab.commits, commits);
        assert_eq!(tab.head, git::HeadState::Branch("feature".to_string()));
        assert_eq!(tab.branch, "feature");
        assert!(tab.error.is_none());
        assert!(
            tab.refs
                .branches
                .iter()
                .any(|branch| branch.name == "feature" && branch.current)
        );
    }

    #[test]
    fn checkout_to_another_existing_tip_preserves_history_and_selection() {
        let fixture = TempRepo::new("history-checkout-tip");
        let repo = Repo::open(fixture.path.to_str().expect("path")).expect("repo");
        repo.create_branch("feature", None).expect("branch");
        repo.commit_with(
            "another tip",
            "",
            &git::CommitOptions {
                allow_empty: true,
                ..Default::default()
            },
        )
        .expect("commit");
        let mut tab = load_tab(fixture.path.to_str().expect("path"), &LogFilter::default());
        let selected = tab.selected_commit().expect("selected commit").sha.clone();
        let old_commits = tab.commits.clone();
        let old_graph = tab.graph_commits.clone();

        checkout_branch_with(&mut tab, "feature", false).expect("checkout");

        assert_eq!(tab.branch, "feature");
        assert_ne!(tab.head_oid.as_deref(), Some(selected.as_str()));
        assert_eq!(
            tab.selected_commit().map(|commit| &commit.sha),
            Some(&selected)
        );
        assert_eq!(tab.commits, old_commits);
        assert_eq!(tab.graph_commits, old_graph);
    }

    #[test]
    fn failed_checkout_keeps_the_created_stash_and_its_history_row() {
        let fixture = TempRepo::new("history-checkout-stash-failure");
        let mut tab = load_tab(fixture.path.to_str().expect("path"), &LogFilter::default());
        std::fs::write(
            fixture.path.join("a.txt"),
            "dirty
",
        )
        .expect("write");

        assert!(checkout_branch_with(&mut tab, "no-such-branch", true).is_err());

        assert_eq!(tab.branch, "main");
        assert_eq!(tab.refs.stashes.len(), 1);
        let oid = &tab.refs.stashes[0].oid;
        assert!(tab.commits.iter().any(|commit| &commit.sha == oid));
        assert!(tab.graph_source().iter().any(|commit| &commit.sha == oid));
    }

    #[test]
    fn checkout_with_stash_conflict_keeps_the_stash_visible() {
        let fixture = TempRepo::new("history-checkout-stash-conflict");
        let path = fixture.path.to_str().expect("path");
        let repo = Repo::open(path).expect("repo");
        repo.checkout_new_branch("feature", "main").expect("branch");
        std::fs::write(fixture.path.join("a.txt"), "feature version\n").expect("write target");
        repo.stage_all().expect("stage");
        repo.commit_with("feature file change", "", &git::CommitOptions::default())
            .expect("commit");
        repo.checkout_branch("main").expect("return to main");
        let mut tab = load_tab(path, &LogFilter::default());
        std::fs::write(fixture.path.join("a.txt"), "local version\n").expect("write local");

        assert_eq!(checkout_branch_with(&mut tab, "feature", true), Ok(true));

        assert_eq!(tab.branch, "feature");
        assert_eq!(tab.conflicts, vec!["a.txt"]);
        assert_eq!(tab.refs.stashes.len(), 1);
        let oid = &tab.refs.stashes[0].oid;
        assert!(tab.commits.iter().any(|commit| &commit.sha == oid));
        assert!(tab.graph_source().iter().any(|commit| &commit.sha == oid));
    }

    #[test]
    fn deleting_the_current_branch_is_refused() {
        let repo = TempRepo::new("deletecurrent");
        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        assert_eq!(tab.branch, "main");
        delete_branch(&mut tab, "main");
        assert!(tab.error.is_some(), "应报告不能删除当前分支");
        assert!(tab.refs.branches.iter().any(|branch| branch.name == "main"));
    }

    #[test]
    fn dirty_checkout_can_stash_first() {
        let root = TempRepo::new("dirty-checkout");
        let branch = "feature/dirty";
        let run = |args: &[&str]| {
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&root.path)
                .args(args)
                .status()
                .expect("git");
            assert!(status.success(), "git {:?}", args);
        };
        run(&["branch", branch]);
        let filter = LogFilter::default();
        let path = root.path.to_str().expect("path");
        let git = Repo::open(path).expect("repo");
        std::fs::write(
            root.path.join("a.txt"),
            "older stash
",
        )
        .expect("write");
        git.stash_push_with("existing", true)
            .expect("existing stash");
        let mut tab = load_tab(path, &filter);
        let original_stashes = tab.refs.stashes.clone();
        let original_commits = tab.commits.clone();
        let original_graph = tab.graph_commits.clone();
        assert!(!is_dirty(&tab), "干净仓库不应被判为脏");
        std::fs::write(
            root.path.join("a.txt"),
            "two
",
        )
        .expect("write");

        checkout_branch_with(&mut tab, branch, true).expect("stash, switch, and restore");

        assert_eq!(tab.branch, branch);
        assert!(is_dirty(&tab), "恢复后改动应在目标分支工作区");
        assert_eq!(tab.refs.stashes, original_stashes);
        assert_eq!(tab.commits, original_commits);
        assert_eq!(tab.graph_commits, original_graph);
        assert_eq!(
            std::fs::read_to_string(root.path.join("a.txt")).expect("read"),
            "two\n",
            "切分支后应恢复原改动"
        );
    }
}
