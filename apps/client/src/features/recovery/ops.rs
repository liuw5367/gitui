//! 恢复的操作：检出提交、拣选、回滚、重置与按 reflog 撤销。

use crate::app::session::{Tab, entered_conflict, reconcile_after_history_write};
use crate::features::changes::ops::refresh_changes;

/// 把某个引用合并进当前分支。
/// 切到某个提交（detached HEAD）。调用方先确认，因为离开当前分支容易误提交。
pub(crate) fn checkout_commit(
    tab: &mut Tab,
    sha: &str,
    defer_history: bool,
) -> Result<String, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.checkout_branch(sha).map_err(|error| error.detail())?;
    return reconcile_after_history_write(tab, defer_history);
}

/// 拣选一个提交到当前分支；冲突时进入冲突态，由冲突界面接手。
pub(crate) fn cherry_pick(
    tab: &mut Tab,
    sha: &str,
    defer_history: bool,
) -> Result<Option<String>, String> {
    return cherry_pick_many(tab, &[sha], defer_history);
}

pub(crate) fn cherry_pick_many(
    tab: &mut Tab,
    shas: &[&str],
    defer_history: bool,
) -> Result<Option<String>, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let previous = repo.operation();
    let outcome = repo.cherry_pick_many(shas);
    let summary = reconcile_after_history_write(tab, defer_history)?;
    match outcome {
        Ok(()) => return Ok(Some(summary)),
        Err(_) if entered_conflict(tab, previous, git::Operation::CherryPick) => return Ok(None),
        Err(error) => return Err(error.detail()),
    }
}

/// 反向提交一个提交；冲突处理同上。
pub(crate) fn revert_commit(
    tab: &mut Tab,
    sha: &str,
    defer_history: bool,
) -> Result<Option<String>, String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    let previous = repo.operation();
    let outcome = repo.revert(sha);
    let summary = reconcile_after_history_write(tab, defer_history)?;
    match outcome {
        Ok(()) => return Ok(Some(summary)),
        Err(_) if entered_conflict(tab, previous, git::Operation::Revert) => return Ok(None),
        Err(error) => return Err(error.detail()),
    }
}

/// 把当前分支重置到某个提交。
pub(crate) fn reset_to(
    tab: &mut Tab,
    sha: &str,
    mode: git::ResetMode,
    defer_history: bool,
) -> Result<(), String> {
    let repo = tab.open_repo().map_err(|error| error.detail())?;
    repo.reset_to(sha, mode).map_err(|error| error.detail())?;
    reconcile_after_history_write(tab, defer_history)?;
    return Ok(());
}

/// 把当前分支重置到某条 reflog 记录（不可撤销，调用方需确认）。
pub(crate) fn undo_to_reflog(tab: &mut Tab, sha: &str) {
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            tab.error = Some(error.detail());
            return;
        }
    };
    match repo.reset_hard(sha) {
        Ok(()) => {
            refresh_changes(tab);
            let filter = tab.filter.clone();
            let mut refreshed = crate::app::session::load_tab_with_executable(
                tab.path.as_str(),
                &filter,
                &tab.git_executable,
            );
            tab.commits = std::mem::take(&mut refreshed.data.commits);
            tab.branch = refreshed.branch;
            tab.head = refreshed.head;
            tab.head_oid = refreshed.head_oid;
            tab.ahead = refreshed.ahead;
            tab.behind = refreshed.behind;
        }
        Err(error) => tab.error = Some(error.detail()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::ops::stage_all_or_none;
    use crate::app::session::load_tab;
    use crate::features::commit::ops::commit_staged;
    use crate::test_support::TempRepo;
    use git::LogFilter;

    #[test]
    fn batch_cherry_pick_resumes_remaining_commits_after_conflict() {
        let fixture = TempRepo::new("pick-sequence");
        let path = fixture.path.to_str().unwrap();
        let run = |args: &[&str]| {
            let output = std::process::Command::new("git")
                .arg("-C")
                .arg(path)
                .args(args)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{args:?}: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            String::from_utf8(output.stdout).unwrap().trim().to_string()
        };
        run(&["checkout", "-qb", "topic"]);
        std::fs::write(fixture.path.join("a.txt"), "topic\n").unwrap();
        run(&["commit", "-qam", "first pick"]);
        let first = run(&["rev-parse", "HEAD"]);
        std::fs::write(fixture.path.join("b.txt"), "second\n").unwrap();
        run(&["add", "b.txt"]);
        run(&["commit", "-qm", "second pick"]);
        let second = run(&["rev-parse", "HEAD"]);
        run(&["checkout", "-q", "main"]);
        std::fs::write(fixture.path.join("a.txt"), "main\n").unwrap();
        run(&["commit", "-qam", "conflicting change"]);

        let mut tab = load_tab(path, &LogFilter::default());
        assert_eq!(
            cherry_pick_many(&mut tab, &[&first, &second], false),
            Ok(None)
        );
        assert_eq!(tab.operation, git::Operation::CherryPick);
        assert_eq!(tab.conflicts, ["a.txt"]);
        assert!(!fixture.path.join("b.txt").exists());

        std::fs::write(fixture.path.join("a.txt"), "resolved\n").unwrap();
        run(&["add", "a.txt"]);
        let repo = tab.open_repo().unwrap();
        repo.continue_operation(git::Operation::CherryPick).unwrap();
        assert_eq!(repo.operation(), git::Operation::None);
        assert_eq!(
            run(&["log", "-2", "--format=%s"]),
            "second pick\nfirst pick"
        );
        assert_eq!(
            std::fs::read_to_string(fixture.path.join("b.txt")).unwrap(),
            "second\n"
        );
    }

    #[test]
    fn conflicting_history_operations_leave_the_workspace_available() {
        use crate::features::refs::ops::{merge_reference, rebase_reference};
        use git::Operation;

        for operation in [
            Operation::CherryPick,
            Operation::Revert,
            Operation::Merge,
            Operation::Rebase,
        ] {
            let fixture = TempRepo::new(operation.id());
            let path = fixture.path.to_str().unwrap();
            let run = |args: &[&str]| {
                let output = std::process::Command::new("git")
                    .arg("-C")
                    .arg(path)
                    .args(args)
                    .output()
                    .unwrap();
                assert!(
                    output.status.success(),
                    "{args:?}: {}",
                    String::from_utf8_lossy(&output.stderr)
                );
                String::from_utf8(output.stdout).unwrap().trim().to_string()
            };
            run(&["checkout", "-qb", "topic"]);
            std::fs::write(fixture.path.join("a.txt"), "topic\n").unwrap();
            run(&["commit", "-qam", "topic"]);
            let topic = run(&["rev-parse", "HEAD"]);
            let base = if operation == Operation::Revert {
                "topic"
            } else {
                "main"
            };
            run(&["checkout", "-qb", "current", base]);
            std::fs::write(fixture.path.join("a.txt"), "current\n").unwrap();
            run(&["commit", "-qam", "current"]);
            let mut tab = load_tab(path, &LogFilter::default());

            match operation {
                Operation::CherryPick => assert_eq!(cherry_pick(&mut tab, &topic, false), Ok(None)),
                Operation::Revert => assert_eq!(revert_commit(&mut tab, &topic, false), Ok(None)),
                Operation::Merge => merge_reference(&mut tab, "topic", false).unwrap(),
                Operation::Rebase => {
                    assert_eq!(rebase_reference(&mut tab, "topic", false), Ok(true))
                }
                Operation::None => unreachable!(),
            }
            assert_eq!(tab.operation, operation);
            assert_eq!(tab.conflicts, ["a.txt"]);
            assert_eq!(tab.conflict_paths, ["a.txt"]);
            assert!(tab.error.is_none());
            assert!(!run(&["ls-files", "-u"]).is_empty());
            crate::features::merge::ops::abort_operation(&mut tab, operation).unwrap();
            assert_eq!(tab.operation, Operation::None);
            assert!(run(&["ls-files", "-u"]).is_empty());
        }
    }

    #[test]
    fn cherry_pick_and_revert_round_trip_through_the_model() {
        let repo = TempRepo::new("pick-revert");
        let path = repo.path.display().to_string();
        std::fs::write(repo.path.join("b.txt"), "bee\n").expect("write");
        let mut tab = load_tab(&path, &LogFilter::default());
        stage_all_or_none(&mut tab, true);
        tab.summary = "add b".to_string();
        commit_staged(&mut tab);
        let picked = tab.commits[0].sha.clone();

        // 回到初始提交，再拣选回来。
        let base = tab.commits[1].sha.clone();
        reset_to(&mut tab, base.as_str(), git::ResetMode::Hard, false).expect("reset");
        assert!(!repo.path.join("b.txt").exists());

        cherry_pick(&mut tab, picked.as_str(), false).expect("cherry-pick");
        assert!(repo.path.join("b.txt").exists(), "拣选应带过来文件");
        assert_eq!(tab.commits[0].summary, "add b");

        let picked = tab.commits[0].sha.clone();
        revert_commit(&mut tab, picked.as_str(), false).expect("revert");
        assert!(!repo.path.join("b.txt").exists(), "回滚应删掉文件");
        assert!(tab.commits[0].summary.contains("Revert"));
    }

    #[test]
    fn reflog_can_be_loaded_on_demand_and_undo_resets_the_branch() {
        let repo = TempRepo::new("reflog");
        let path = repo.path.display().to_string();
        std::fs::write(repo.path.join("a.txt"), "two\n").expect("write");
        let mut tab = load_tab(&path, &LogFilter::default());
        stage_all_or_none(&mut tab, true);
        tab.summary = "second".to_string();
        commit_staged(&mut tab);

        // 提交后 reflog 顶部应是这次 commit。
        let mut tab = load_tab(&path, &LogFilter::default());
        let reflog = git::Repo::open(path.as_str())
            .expect("repo")
            .reflog(100)
            .expect("reflog");
        assert!(!reflog.is_empty());
        assert_eq!(reflog[0].action, "commit");
        let newest = tab.commits[0].sha.clone();

        // 撤销到 reflog 里第一条之外的记录（即上一个提交）。
        let target_sha = reflog
            .iter()
            .find(|entry| entry.sha != newest)
            .expect("older entry")
            .sha
            .clone();
        undo_to_reflog(&mut tab, target_sha.as_str());

        assert_eq!(tab.commits[0].sha, target_sha, "分支应回到目标提交");
        let reflog_after = git::Repo::open(path.as_str())
            .expect("repo")
            .reflog(3)
            .expect("reflog after undo");
        assert!(
            !reflog_after.is_empty() && reflog_after[0].action == "reset",
            "撤销本身也应留下 reflog 记录"
        );
    }
}
