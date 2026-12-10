//! 本模块负责提交与改写历史：提交、改写说明、合并提交、重置与改写前置检查。

use domain::GitError;

use crate::error::rewrite_error;
#[cfg(test)]
use crate::exec::run_git;
use crate::merge::Operation;
use crate::query::Repo;

/// 一次提交的结果。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CommitOutcome {
    /// 新提交的完整 SHA。
    pub sha: String,
    /// 钩子与 Git 的输出（成功或失败都有）。
    pub log: String,
}

/// 历史改写的结果。贮藏恢复或清理未完成时带回用户提示。
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RewriteOutcome {
    /// 恢复或清理本地 changes 的具体问题。
    pub stash_warning: Option<String>,
}

/// 提交开关。默认是普通提交。
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CommitOptions {
    /// 改写上一条提交（`--amend`）。
    pub amend: bool,
    /// 追加 `Signed-off-by`（`--signoff`）。
    pub signoff: bool,
    /// 跳过 pre-commit / commit-msg 钩子（`--no-verify`）。
    pub no_verify: bool,
    /// 允许空提交（`--allow-empty`），空仓库的第一次提交需要它。
    pub allow_empty: bool,
}

impl CommitOptions {
    /// 转成 `git commit` 的开关参数，顺序固定便于测试。
    pub fn flags(&self) -> Vec<&'static str> {
        let mut flags: Vec<&'static str> = Vec::new();
        if self.amend {
            flags.push("--amend");
        }
        if self.signoff {
            flags.push("--signoff");
        }
        if self.no_verify {
            flags.push("--no-verify");
        }
        if self.allow_empty {
            flags.push("--allow-empty");
        }
        return flags;
    }
}

/// 改写历史时一行的动作。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RewriteMark {
    Pick,
    Reword,
    Squash,
}

impl RewriteMark {
    fn command(self) -> &'static str {
        return match self {
            RewriteMark::Pick => "pick",
            RewriteMark::Reword => "reword",
            RewriteMark::Squash => "squash",
        };
    }
}

/// 交互式变基中允许应用生成的 todo 动作。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RebaseAction {
    Pick,
    Fixup,
    Drop,
}

impl RebaseAction {
    fn command(self) -> &'static str {
        match self {
            Self::Pick => "pick",
            Self::Fixup => "fixup",
            Self::Drop => "drop",
        }
    }
}

/// `git reset` 的三种模式（设计板 22 的 Move current branch）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResetMode {
    /// 只移动分支，保留暂存区与工作区。
    Soft,
    /// 移动分支并重置暂存区，保留工作区改动。
    Mixed,
    /// 移动分支并丢弃暂存区与工作区改动。
    Hard,
}

impl ResetMode {
    pub fn id(self) -> &'static str {
        return match self {
            ResetMode::Soft => "soft",
            ResetMode::Mixed => "mixed",
            ResetMode::Hard => "hard",
        };
    }
}

impl Repo {
    /// 提交暂存区，返回提交 SHA 与钩子输出。
    ///
    /// 钩子的 stdout/stderr 由 `git commit` 合并返回；失败时错误里带有同样的
    /// 输出，界面据此显示钩子日志（设计板的 `hook-box`）。
    pub fn commit(&self, summary: &str, description: &str) -> Result<CommitOutcome, GitError> {
        return self.commit_with(summary, description, &CommitOptions::default());
    }

    /// 带开关的提交：改写上一条、追加 sign-off、跳过钩子。
    pub fn commit_with(
        &self,
        summary: &str,
        description: &str,
        options: &CommitOptions,
    ) -> Result<CommitOutcome, GitError> {
        let message = if description.trim().is_empty() {
            summary.to_string()
        } else {
            format!("{}\n\n{}", summary, description)
        };
        let mut args: Vec<&str> = vec!["commit"];
        args.extend(options.flags());
        args.push("-m");
        args.push(message.as_str());
        let program = self.executable.path().display().to_string();
        let mut command = self.executable.command();
        command
            .arg("-C")
            .arg(&self.root)
            .args(&args)
            .env("GIT_TERMINAL_PROMPT", "0");
        let output =
            crate::exec::observed_output(&mut command, Some(&self.root)).map_err(|error| {
                GitError::Spawn {
                    program: program.clone(),
                    reason: error.to_string(),
                }
            })?;
        let log = {
            let mut text = String::from_utf8_lossy(&output.stdout).to_string();
            text.push_str(&String::from_utf8_lossy(&output.stderr));
            text.trim().to_string()
        };
        if !output.status.success() {
            return Err(GitError::HookFailed { log });
        }
        let sha = self.run_git(&["rev-parse", "HEAD"])?;
        return Ok(CommitOutcome {
            sha: String::from_utf8_lossy(&sha).trim().to_string(),
            log,
        });
    }

    /// 改写连续线性区间，原样重放区间之后的提交。冲突由调用方继续或放弃。
    pub fn rebase_todo(
        &self,
        branch: &str,
        head: &str,
        selected: &[String],
        steps: &[(String, RebaseAction)],
    ) -> Result<(), GitError> {
        self.ensure_clean_for_rebase_todo()?;
        if !matches!(self.head_state(), crate::HeadState::Branch(name) if name == branch)
            || self.head_oid().as_deref() != Some(head)
        {
            return Err(rewrite_error("The branch or HEAD changed.".into()));
        }
        let Some(oldest) = selected.first() else {
            return Err(rewrite_error("Select at least two commits.".into()));
        };
        if selected.len() < 2
            || selected.len() != steps.len()
            || selected
                .iter()
                .any(|sha| steps.iter().filter(|(step, _)| step == sha).count() != 1)
        {
            return Err(rewrite_error(
                "The todo must include each selected commit exactly once.".into(),
            ));
        }
        let ancestry = self.lines(&["rev-list", "--first-parent", head])?;
        let Some(index) = ancestry.iter().position(|sha| sha == oldest) else {
            return Err(rewrite_error(
                "The selection must be on the current branch.".into(),
            ));
        };
        let base = ancestry.get(index + 1);
        let range = base.map_or_else(|| head.to_string(), |base| format!("{base}..{head}"));
        let history = self.lines(&["rev-list", "--reverse", range.as_str()])?;
        if !history.starts_with(selected)
            || history.len() != index + 1
            || !self
                .lines(&["rev-list", "--merges", range.as_str()])?
                .is_empty()
        {
            return Err(rewrite_error(
                "Select consecutive commits in a linear branch history.".into(),
            ));
        }
        if steps
            .iter()
            .find(|(_, action)| *action != RebaseAction::Drop)
            .is_none_or(|(_, action)| *action != RebaseAction::Pick)
        {
            return Err(rewrite_error(
                "The first retained commit must be Pick.".into(),
            ));
        }

        let mut todo = String::new();
        for (sha, action) in steps {
            todo.push_str(&format!("{} {sha}\n", action.command()));
        }
        for sha in &history[selected.len()..] {
            todo.push_str(&format!("pick {sha}\n"));
        }
        self.run_git_combined_without_hooks(
            &[
                "rebase",
                "-i",
                "--no-verify",
                "--no-autostash",
                "--no-rebase-merges",
                "--no-update-refs",
                "--reapply-cherry-picks",
                "--empty=keep",
                base.map_or("--root", String::as_str),
            ],
            &[
                (
                    "GIT_SEQUENCE_EDITOR",
                    "sh -c 'printf \"%s\" \"$GITUI_REBASE_TODO\" > \"$1\"' gitui",
                ),
                ("GITUI_REBASE_TODO", &todo),
                ("GIT_EDITOR", "true"),
                ("GIT_TERMINAL_PROMPT", "0"),
            ],
        )?;
        Ok(())
    }

    /// 改写某个提交的说明，不改内容（脚本化 `git rebase -i`）。
    ///
    /// 本地改动先用 `stash push -u` 保存，改写完成后按原暂存状态恢复；历史改写
    /// 不运行 hooks。目标提交必须在 HEAD 的历史上，且仓库不能有进行中的 Git 操作。
    pub fn reword_commit(&self, sha: &str, message: &str) -> Result<RewriteOutcome, GitError> {
        let target = self.full_sha(sha)?;
        self.ensure_no_operation()?;
        if !self.is_ancestor(target.as_str(), "HEAD")? {
            return Err(rewrite_error(format!("{sha} 不在当前分支的历史上")));
        }
        let base = format!("{target}^");
        return self.rewrite_with_stash(&base, &[(target, RewriteMark::Reword)], message);
    }

    /// 把 `from..=to` 这一段合成一个提交，说明用 `message`。
    ///
    /// 只接受连续、不含合并提交的区间；`to` 之后的提交原样保留。
    pub fn squash_commits(
        &self,
        from: &str,
        to: &str,
        message: &str,
    ) -> Result<RewriteOutcome, GitError> {
        let first = self.full_sha(from)?;
        let last = self.full_sha(to)?;
        self.ensure_no_operation()?;
        if first == last {
            return Err(rewrite_error("至少要选两个提交才能合并".to_string()));
        }
        if !self.is_ancestor(first.as_str(), last.as_str())? {
            return Err(rewrite_error(format!(
                "{from} 不是 {to} 的祖先，无法合并这一段"
            )));
        }
        if !self.is_ancestor(last.as_str(), "HEAD")? {
            return Err(rewrite_error(format!("{to} 不在当前分支的历史上")));
        }
        let base = format!("{first}^");
        // 区间内的提交从旧到新列出；第一条 pick，其余 squash。
        // 用两个参数形式（`rev-list <base>..<last>` 在某些 SHA 组合下会被当成路径）。
        let range = format!("{}..{}", base, last);
        let shas: Vec<String> = self.lines(&["rev-list", "--reverse", range.as_str()])?;
        if shas.len() < 2 {
            return Err(rewrite_error("至少要选两个提交才能合并".to_string()));
        }
        let mut marks: Vec<(String, RewriteMark)> = Vec::new();
        for (index, sha) in shas.iter().enumerate() {
            let mark = if index == 0 {
                RewriteMark::Pick
            } else {
                RewriteMark::Squash
            };
            marks.push((sha.clone(), mark));
        }
        return self.rewrite_with_stash(&base, &marks, message);
    }

    /// 当前分支尖端是否等于 `sha`（界面上用来提示「只能改到分支尖端」）。
    pub fn is_tip(&self, sha: &str) -> bool {
        let target = match self.full_sha(sha) {
            Ok(target) => target,
            Err(_) => return false,
        };
        return self
            .full_sha("HEAD")
            .map(|head| head == target)
            .unwrap_or(false);
    }

    /// reword 与 squash 是否可启动；本地 changes 会由操作自动贮藏和恢复。
    pub fn can_rewrite(&self) -> Result<(), String> {
        if self.operation() != Operation::None {
            return Err("有进行中的操作，先完成或放弃它".to_string());
        }
        return Ok(());
    }

    fn ensure_no_operation(&self) -> Result<(), GitError> {
        return self.can_rewrite().map_err(rewrite_error);
    }

    fn ensure_clean_for_rebase_todo(&self) -> Result<(), GitError> {
        self.ensure_no_operation()?;
        if !self.status()?.is_empty() {
            return Err(rewrite_error(
                "工作区有未提交的改动，先提交或贮藏".to_string(),
            ));
        }
        Ok(())
    }

    fn full_sha(&self, reference: &str) -> Result<String, GitError> {
        let output = self.run_git(&["rev-parse", reference])?;
        return Ok(String::from_utf8_lossy(&output).trim().to_string());
    }

    pub fn is_ancestor(&self, ancestor: &str, descendant: &str) -> Result<bool, GitError> {
        let program = self.executable.path().display().to_string();
        let mut command = self.executable.command();
        command
            .arg("-C")
            .arg(&self.root)
            .args(["merge-base", "--is-ancestor", ancestor, descendant])
            .env("GIT_TERMINAL_PROMPT", "0");
        let output =
            crate::exec::observed_output(&mut command, Some(&self.root)).map_err(|error| {
                GitError::Spawn {
                    program,
                    reason: error.to_string(),
                }
            })?;
        // 0 = 是祖先，1 = 不是，其它按失败处理。
        return Ok(output.status.code() == Some(0));
    }

    /// 生成 todo 与提交说明，跑一次脚本化 `rebase -i`；失败一律回滚。
    fn rewrite(
        &self,
        base: &str,
        marks: &[(String, RewriteMark)],
        message: &str,
    ) -> Result<(), GitError> {
        // todo 由我们自己写全，不用 sed 改 git 生成的模板。
        let shas: Vec<String> =
            self.lines(&["rev-list", "--reverse", format!("{base}..HEAD").as_str()])?;
        if shas.is_empty() {
            return Err(rewrite_error("没有需要重写的提交".to_string()));
        }
        let mut todo = String::new();
        for sha in &shas {
            let mark = marks
                .iter()
                .find(|(target, _)| target == sha)
                .map(|(_, mark)| *mark)
                .unwrap_or(RewriteMark::Pick);
            todo.push_str(mark.command());
            todo.push(' ');
            todo.push_str(sha);
            todo.push('\n');
        }
        let dir = std::env::temp_dir();
        let stamp = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        );
        let todo_path = dir.join(format!("gitclient-todo-{stamp}.txt"));
        let editor_path = dir.join(format!("gitclient-editor-{stamp}.sh"));
        let sequence_path = dir.join(format!("gitclient-sequence-{stamp}.sh"));
        std::fs::write(&todo_path, &todo).map_err(|error| GitError::Unreadable {
            path: todo_path.display().to_string(),
            reason: error.to_string(),
        })?;
        // 序列编辑器：把 git 的模板整体覆盖成我们的 todo。
        let sequence = format!("#!/bin/sh\ncat \"{}\" > \"$1\"\n", todo_path.display());
        std::fs::write(&sequence_path, sequence).map_err(|error| GitError::Unreadable {
            path: sequence_path.display().to_string(),
            reason: error.to_string(),
        })?;
        // 提交信息编辑器：写入用户给的说明。
        let message_path = dir.join(format!("gitclient-message-{stamp}.txt"));
        std::fs::write(&message_path, message).map_err(|error| GitError::Unreadable {
            path: message_path.display().to_string(),
            reason: error.to_string(),
        })?;
        let editor = format!("#!/bin/sh\ncat \"{}\" > \"$1\"\n", message_path.display());
        std::fs::write(&editor_path, editor).map_err(|error| GitError::Unreadable {
            path: editor_path.display().to_string(),
            reason: error.to_string(),
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for path in [&sequence_path, &editor_path] {
                let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755));
            }
        }
        let result = self.run_git_combined_without_hooks(
            &["rebase", "-i", "--no-verify", base],
            &[
                (
                    "GIT_SEQUENCE_EDITOR",
                    sequence_path.to_str().unwrap_or("true"),
                ),
                ("GIT_EDITOR", editor_path.to_str().unwrap_or("true")),
                ("GIT_TERMINAL_PROMPT", "0"),
            ],
        );
        for path in [&todo_path, &sequence_path, &editor_path, &message_path] {
            let _ = std::fs::remove_file(path);
        }
        if result.is_err() {
            // 失败就回到改写前，别把仓库留在半截状态。
            let _ = self.run_git(&["rebase", "--abort"]);
        }
        result?;
        return Ok(());
    }

    fn rewrite_with_stash(
        &self,
        base: &str,
        marks: &[(String, RewriteMark)],
        message: &str,
    ) -> Result<RewriteOutcome, GitError> {
        let stash_oid = self.stash_worktree_for_rewrite()?;
        let result = self.rewrite(base, marks, message);
        let restore = stash_oid
            .as_deref()
            .map(|oid| self.restore_rewrite_stash(oid));

        match (result, restore) {
            (Ok(()), None) | (Ok(()), Some(Ok(()))) => Ok(RewriteOutcome::default()),
            (Ok(()), Some(Err(warning))) => Ok(RewriteOutcome {
                stash_warning: Some(warning),
            }),
            (Err(error), None) | (Err(error), Some(Ok(()))) => Err(error),
            (Err(error), Some(Err(warning))) => Err(rewrite_error(format!(
                "{}；历史改写已回滚，但本地改动恢复失败且仍保存在 stash {}：{}",
                error.detail(),
                stash_oid.as_deref().unwrap_or_default(),
                warning
            ))),
        }
    }

    fn stash_worktree_for_rewrite(&self) -> Result<Option<String>, GitError> {
        if self.status()?.is_empty() {
            return Ok(None);
        }
        let previous = self
            .run_git(&["rev-parse", "--verify", "--quiet", "refs/stash"])
            .ok()
            .map(|output| String::from_utf8_lossy(&output).trim().to_string());
        self.run_git(&[
            "stash",
            "push",
            "--include-untracked",
            "--message",
            "GitUI history rewrite",
        ])?;
        let current = self
            .run_git(&["rev-parse", "--verify", "--quiet", "refs/stash"])
            .ok()
            .map(|output| String::from_utf8_lossy(&output).trim().to_string());
        let Some(oid) = current.filter(|oid| Some(oid) != previous.as_ref()) else {
            return Err(rewrite_error(
                "贮藏本地改动失败，已取消历史改写".to_string(),
            ));
        };
        if !self.status()?.is_empty() {
            let warning = self.restore_rewrite_stash(&oid).err();
            let detail = match warning {
                Some(warning) => format!(
                    "贮藏后工作区仍有改动，已取消历史改写；本地改动仍保存在 stash {oid}：{warning}"
                ),
                None => "贮藏后工作区仍有改动，已取消历史改写".to_string(),
            };
            return Err(rewrite_error(detail));
        }
        Ok(Some(oid))
    }

    fn restore_rewrite_stash(&self, oid: &str) -> Result<(), String> {
        self.run_git(&["stash", "apply", "--index", oid])
            .map_err(|error| error.detail())?;
        let entries = self
            .lines(&["stash", "list", "--format=%H"])
            .map_err(|error| error.detail())?;
        let Some(index) = entries.iter().position(|entry| entry == oid) else {
            return Err(format!("找不到已恢复的 stash {oid}，请手动检查贮藏列表"));
        };
        let reference = format!("stash@{{{index}}}");
        self.run_git(&["stash", "drop", reference.as_str()])
            .map_err(|error| error.detail())?;
        Ok(())
    }

    fn run_git_combined_without_hooks(
        &self,
        args: &[&str],
        envs: &[(&str, &str)],
    ) -> Result<String, GitError> {
        let stamp = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        );
        let hooks_path = std::env::temp_dir().join(format!("gitui-empty-hooks-{stamp}"));
        std::fs::create_dir(&hooks_path).map_err(|error| GitError::Unreadable {
            path: hooks_path.display().to_string(),
            reason: error.to_string(),
        })?;
        let hooks_path = hooks_path.to_string_lossy().into_owned();
        let executable = self
            .executable
            .clone()
            .with_config("core.hooksPath", &hooks_path);
        let result =
            crate::exec::run_git_combined_with_executable_env(&executable, &self.root, args, envs);
        let _ = std::fs::remove_dir(&hooks_path);
        result
    }

    /// 把当前分支重置到某个提交（`git reset --hard <sha>`）。
    ///
    /// 用于 reflog 的撤销；调用方必须先确认，未提交的改动会被丢弃。
    pub fn reset_hard(&self, sha: &str) -> Result<(), GitError> {
        self.run_git(&["reset", "--hard", sha])?;
        return Ok(());
    }

    /// 把当前分支重置到某个提交（`git reset --soft|--mixed|--hard`）。
    pub fn reset_to(&self, sha: &str, mode: ResetMode) -> Result<(), GitError> {
        let flag = match mode {
            ResetMode::Soft => "--soft",
            ResetMode::Mixed => "--mixed",
            ResetMode::Hard => "--hard",
        };
        self.run_git(&["reset", flag, sha])?;
        return Ok(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::query::testkit::*;
    use std::path::Path;

    #[test]
    fn rebase_todo_reorders_drops_and_fixes_up_without_omitting_the_tail() {
        let (_guard, path) = fixture("interactive-todo", &[("base.txt", "base\n")], "base");
        let repo = Repo::open(&path).unwrap();
        let add = |file: &str, subject: &str| {
            std::fs::write(repo.root().join(file), subject).unwrap();
            repo.stage_all().unwrap();
            repo.commit(subject, "").unwrap().sha
        };
        let first = add("a.txt", "first");
        let second = add("b.txt", "second");
        let third = add("c.txt", "third");
        let drop = add("d.txt", "drop");
        let head = add("tail.txt", "tail");
        let branch = repo.abbrev_branch().unwrap();
        let selected = [first.clone(), second.clone(), third.clone(), drop.clone()];
        let steps = [
            (second, RebaseAction::Pick),
            (first, RebaseAction::Fixup),
            (third, RebaseAction::Pick),
            (drop, RebaseAction::Drop),
        ];
        repo.rebase_todo(&branch, &head, &selected, &steps).unwrap();

        let history = repo.log(10, "").unwrap();
        assert_eq!(
            history
                .iter()
                .map(|commit| commit.summary.as_str())
                .collect::<Vec<_>>(),
            ["tail", "third", "second", "base"]
        );
        assert!(repo.root().join("a.txt").exists());
        assert!(repo.root().join("b.txt").exists());
        assert!(!repo.root().join("d.txt").exists());
    }

    #[test]
    fn rebase_todo_conflict_can_be_aborted_to_the_original_head() {
        let (_guard, path) = fixture("interactive-conflict", &[("a.txt", "base\n")], "base");
        let repo = Repo::open(&path).unwrap();
        let change = |contents: &str, subject: &str| {
            std::fs::write(repo.root().join("a.txt"), contents).unwrap();
            repo.stage_all().unwrap();
            repo.commit(subject, "").unwrap().sha
        };
        let first = change("one\n", "first");
        let head = change("two\n", "second");
        let branch = repo.abbrev_branch().unwrap();
        assert!(
            repo.rebase_todo(
                &branch,
                &head,
                &[first.clone(), head.clone()],
                &[
                    (head.clone(), RebaseAction::Pick),
                    (first, RebaseAction::Pick)
                ]
            )
            .is_err()
        );
        assert_eq!(repo.operation(), crate::Operation::Rebase);
        assert!(repo.conflict_sides("a.txt").is_ok());
        repo.abort_operation(crate::Operation::Rebase).unwrap();
        assert_eq!(repo.head_oid().as_deref(), Some(head.as_str()));
    }

    #[test]
    fn commit_records_summary_and_description() {
        let (_guard, path) = fixture("commit", &[("a.txt", "one\n")], "base");
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");
        repo.stage_all().expect("stage");
        let outcome = repo
            .commit("add second line", "A longer description.")
            .expect("commit");
        assert_eq!(outcome.sha.len(), 40);
        let head = repo.log(1, "").expect("log").remove(0);
        assert_eq!(head.sha, outcome.sha);
        assert_eq!(head.summary, "add second line");
    }

    #[test]
    fn failing_hook_reports_its_log() {
        let (_guard, path) = fixture("hooks", &[("a.txt", "one\n")], "base");
        let repo = Repo::open(&path).expect("open");
        // 让 pre-commit 钩子失败。
        let hook = repo.root().join(".git/hooks/pre-commit");
        std::fs::write(&hook, "#!/bin/sh\necho 'lint failed' >&2\nexit 1\n").expect("write");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut permissions = std::fs::metadata(&hook).expect("meta").permissions();
            permissions.set_mode(0o755);
            std::fs::set_permissions(&hook, permissions).expect("chmod");
        }
        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");
        repo.stage_all().expect("stage");

        let error = repo.commit("should fail", "").expect_err("hook failure");
        match error {
            GitError::HookFailed { log } => {
                assert!(
                    log.contains("lint failed"),
                    "钩子输出应包含在日志里：{}",
                    log
                );
            }
            other => panic!("期望 HookFailed，实际 {:?}", other),
        }
        // 失败后暂存区保留，历史没有新增提交。
        assert_eq!(repo.log(10, "").expect("log").len(), 1);
    }

    #[test]
    fn commit_options_map_to_flags_in_fixed_order() {
        assert!(CommitOptions::default().flags().is_empty());
        let all = CommitOptions {
            amend: true,
            signoff: true,
            no_verify: true,
            allow_empty: true,
        };
        assert_eq!(
            all.flags(),
            vec!["--amend", "--signoff", "--no-verify", "--allow-empty"]
        );
    }

    #[test]
    fn amend_replaces_the_last_commit_and_signoff_adds_a_trailer() {
        let (_guard, path) = fixture("amend", &[("a.txt", "one\n")], "first");
        let repo = Repo::open(&path).expect("open");
        let before = repo.log(1, "").expect("log").remove(0).sha;

        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");
        repo.stage_all().expect("stage");
        repo.commit_with(
            "second",
            "",
            &CommitOptions {
                signoff: true,
                ..CommitOptions::default()
            },
        )
        .expect("commit with signoff");
        let message = run_git(repo.root(), &["log", "-1", "--format=%B"]).expect("log");
        let message = String::from_utf8_lossy(&message).to_string();
        assert!(message.contains("Signed-off-by:"), "缺 sign-off：{message}");

        // amend 不新增提交，只改写最后一条。
        let count_before = repo.log(100, "").expect("log").len();
        repo.commit_with(
            "amended",
            "",
            &CommitOptions {
                amend: true,
                ..CommitOptions::default()
            },
        )
        .expect("amend");
        let commits = repo.log(100, "").expect("log");
        assert_eq!(commits.len(), count_before);
        assert_eq!(commits[0].summary, "amended");
        assert_ne!(commits[0].sha, before);
    }

    #[test]
    fn no_verify_skips_a_failing_hook() {
        let (_guard, path) = fixture("noverify", &[("a.txt", "one\n")], "first");
        let hooks = Path::new(&path).join(".git/hooks");
        std::fs::create_dir_all(&hooks).expect("hooks dir");
        let pre_commit = hooks.join("pre-commit");
        std::fs::write(&pre_commit, "#!/bin/sh\nexit 1\n").expect("write hook");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&pre_commit, std::fs::Permissions::from_mode(0o755))
                .expect("chmod");
        }
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");
        repo.stage_all().expect("stage");

        assert!(repo.commit("blocked", "").is_err(), "钩子应阻止提交");
        repo.commit_with(
            "bypass",
            "",
            &CommitOptions {
                no_verify: true,
                ..CommitOptions::default()
            },
        )
        .expect("--no-verify 应跳过钩子");
        assert_eq!(repo.log(1, "").expect("log")[0].summary, "bypass");
    }

    #[test]
    fn reset_modes_decide_what_survives() {
        let (_guard, path) = fixture("reset", &[("a.txt", "one\n")], "base");
        let repo = Repo::open(&path).expect("open");
        let base = repo.log(1, "").expect("log").remove(0).sha;
        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");
        repo.stage_all().expect("stage");
        repo.commit("second", "").expect("commit");

        // --soft 保留暂存区。
        repo.reset_to(base.as_str(), ResetMode::Soft).expect("soft");
        assert_eq!(repo.log(1, "").expect("log").remove(0).sha, base);
        assert!(
            repo.status()
                .expect("status")
                .iter()
                .any(|entry| entry.is_staged())
        );

        repo.reset_to(base.as_str(), ResetMode::Mixed)
            .expect("mixed");
        let status = repo.status().expect("status");
        assert_eq!(status.len(), 1);
        assert!(!status[0].is_staged());
        assert_eq!(
            std::fs::read_to_string(repo.root().join("a.txt")).unwrap(),
            "two\n"
        );

        // --hard 丢掉改动。
        repo.reset_to(base.as_str(), ResetMode::Hard).expect("hard");
        assert!(repo.status().expect("status").is_empty());
        assert_eq!(
            std::fs::read_to_string(repo.root().join("a.txt")).expect("read"),
            "one\n"
        );
        assert_eq!(ResetMode::Mixed.id(), "mixed");
    }

    #[test]
    fn reword_rewrites_one_message_and_keeps_the_tree() {
        let (_guard, path) = fixture("reword", &[("a.txt", "one\n")], "first");
        let repo = Repo::open(&path).expect("open");
        for (file, message) in [("b.txt", "second"), ("c.txt", "third")] {
            std::fs::write(repo.root().join(file), "x\n").expect("write");
            repo.stage_all().expect("stage");
            repo.commit(message, "").expect("commit");
        }
        let before = repo.log(10, "").expect("log");
        assert_eq!(before.len(), 3);
        let tree_before = run_git(repo.root(), &["rev-parse", "HEAD^{tree}"]).expect("tree");
        let target = before[1].sha.clone();

        repo.reword_commit(target.as_str(), "second (reworded)")
            .expect("reword");

        let after = repo.log(10, "").expect("log");
        assert_eq!(after.len(), 3, "改写不改变提交数");
        // 顺序是新的在前：第三条（原 second）现在是 after[1]。
        assert_eq!(after[1].summary, "second (reworded)");
        // 内容没变：树对象一致。
        let tree_after = run_git(repo.root(), &["rev-parse", "HEAD^{tree}"]).expect("tree");
        assert_eq!(tree_before, tree_after, "改写说明不应改动内容");
        // HEAD 之后的提交被重放，SHA 会变但说明保留。
        assert_eq!(after[0].summary, "third");
        assert_eq!(repo.operation(), Operation::None, "不应留下进行中的操作");
    }

    #[test]
    fn squash_squashes_a_contiguous_range() {
        let (_guard, path) = fixture("squash", &[("a.txt", "one\n")], "first");
        let repo = Repo::open(&path).expect("open");
        for (file, message) in [("b.txt", "second"), ("c.txt", "third")] {
            std::fs::write(repo.root().join(file), "x\n").expect("write");
            repo.stage_all().expect("stage");
            repo.commit(message, "").expect("commit");
        }
        let before = repo.log(10, "").expect("log");
        let tree_before = run_git(repo.root(), &["rev-parse", "HEAD^{tree}"]).expect("tree");
        // 合并最近两个（third + second）。
        let newest = before[0].sha.clone();
        let older = before[1].sha.clone();
        repo.squash_commits(older.as_str(), newest.as_str(), "squashed")
            .expect("squash");

        let after = repo.log(10, "").expect("log");
        assert_eq!(after.len(), 2, "两个并成一个");
        assert_eq!(after[0].summary, "squashed");
        assert_eq!(after[1].summary, "first");
        let tree_after = run_git(repo.root(), &["rev-parse", "HEAD^{tree}"]).expect("tree");
        assert_eq!(tree_before, tree_after, "合并后内容必须一致");
        // 所有文件都还在。
        for file in ["a.txt", "b.txt", "c.txt"] {
            assert!(repo.root().join(file).exists(), "{file} 应保留");
        }
    }

    #[test]
    fn reword_preserves_staged_unstaged_and_untracked_changes() {
        let (_guard, path) = fixture("dirty-rewrite", &[("a.txt", "one\n")], "first");
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("b.txt"), "second\n").expect("write");
        repo.stage_all().expect("stage");
        repo.commit("second", "").expect("second commit");
        let head = repo.log(1, "").expect("log")[0].sha.clone();
        std::fs::write(repo.root().join("a.txt"), "staged\n").expect("write staged");
        repo.stage_all().expect("stage staged changes");
        std::fs::write(repo.root().join("a.txt"), "worktree\n").expect("write worktree");
        std::fs::write(repo.root().join("new.txt"), "untracked\n").expect("write untracked");

        let outcome = repo
            .reword_commit(head.as_str(), "second (edited)")
            .expect("dirty worktree can be reworded");
        assert!(outcome.stash_warning.is_none());
        assert_eq!(
            repo.log(1, "").expect("log")[0].summary,
            "second (edited)",
            "目标提交说明应更新"
        );
        assert_eq!(
            std::fs::read_to_string(repo.root().join("a.txt")).expect("read"),
            "worktree\n",
            "未暂存内容应恢复"
        );
        assert_eq!(
            std::fs::read_to_string(repo.root().join("new.txt")).expect("read"),
            "untracked\n",
            "未跟踪文件应恢复"
        );
        let staged =
            run_git(repo.root(), &["diff", "--cached", "--", "a.txt"]).expect("staged diff");
        assert!(
            String::from_utf8_lossy(&staged).contains("+staged"),
            "暂存内容应恢复到 index"
        );
        let unstaged = run_git(repo.root(), &["diff", "--", "a.txt"]).expect("worktree diff");
        assert!(
            String::from_utf8_lossy(&unstaged).contains("+worktree"),
            "未暂存内容应留在工作区"
        );
        assert!(repo.refs().expect("refs").stashes.is_empty());
    }

    #[test]
    fn squash_needs_two_commits() {
        let (_guard, path) = fixture("squash-single", &[("a.txt", "one\n")], "only");
        let repo = Repo::open(&path).expect("open");
        let head = repo.log(1, "").expect("log")[0].sha.clone();
        let error = repo.squash_commits(head.as_str(), head.as_str(), "nope");
        assert!(error.is_err(), "单提交不该允许合并：{:?}", error);
        let detail = error.unwrap_err().detail();
        assert!(
            detail.contains("两个提交"),
            "错误应说明原因，实际：{detail}"
        );
    }
}
