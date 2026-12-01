//! 本模块负责读补丁与统计：区间 diff、单提交补丁、单文件补丁与逐文件行数。
//!
//! 补丁在 git 边界上就解析成 `domain::diff::Patch`，界面不再解析补丁文本；
//! 原始文本随解析结果一起返回（`Patch::raw`），供导出 patch、复制等要求字节
//! 一致的场合使用。

use domain::diff::Patch;
use domain::{DiffStat, GitError};

use crate::query::Repo;

#[cfg(test)]
use crate::exec::run_git;

fn preview_records(records: &[u8], requested: Option<&str>) -> Vec<domain::diff::PreviewFile> {
    use domain::diff::{PreviewFile, PreviewSide, is_native_preview_container};
    use std::path::Path;

    let mut fields = records.split(|byte| *byte == 0).peekable();
    let mut files = Vec::new();
    while let Some(header) = fields.next_if(|field| field.starts_with(b":")) {
        let Ok(header) = std::str::from_utf8(header) else {
            break;
        };
        let parts = header.split_ascii_whitespace().collect::<Vec<_>>();
        let [old_mode, new_mode, old_oid, new_oid, status] = parts.as_slice() else {
            break;
        };
        let Some(old_path) = fields.next() else { break };
        let new_path = if status.starts_with(['R', 'C']) {
            let Some(path) = fields.next() else { break };
            path
        } else {
            old_path
        };
        let side = |mode: &str, oid: &str, path: &[u8]| {
            if !mode.starts_with("100") {
                return None;
            }
            Some(PreviewSide {
                path: std::str::from_utf8(path).ok()?.to_owned(),
                oid: oid.bytes().any(|byte| byte != b'0').then(|| oid.to_owned()),
            })
        };
        let before = side(old_mode.trim_start_matches(':'), old_oid, old_path);
        let after = side(new_mode, new_oid, new_path);
        if before.is_some() || after.is_some() {
            files.push(PreviewFile {
                before,
                after,
                worktree_stamp: None,
            });
        }
    }

    // --numstat -z follows --raw -z and reports binary paths without quoting.
    let mut without_text = std::collections::HashSet::new();
    while let Some(record) = fields.next().filter(|field| !field.is_empty()) {
        let mut columns = record.splitn(3, |byte| *byte == b'\t');
        let (Some(added), Some(deleted), Some(path)) =
            (columns.next(), columns.next(), columns.next())
        else {
            break;
        };
        let path = if path.is_empty() {
            fields.next(); // preimage path for a rename or copy
            fields.next().unwrap_or_default()
        } else {
            path
        };
        if (added == b"-" && deleted == b"-") || (added == b"0" && deleted == b"0") {
            without_text.insert(path);
        }
    }
    files.retain(|file| {
        let is_requested = requested.is_none_or(|path| {
            file.path() == path || file.before.as_ref().is_some_and(|side| side.path == path)
        });
        is_requested
            && (without_text.contains(file.path().as_bytes())
                || is_native_preview_container(Path::new(file.path()))
                || file
                    .before
                    .as_ref()
                    .is_some_and(|side| is_native_preview_container(Path::new(&side.path))))
    });
    files
}

impl Repo {
    /// 打开工作区文件的外部 Diff，使用与 Changes 相同的比较基准。
    pub fn open_worktree_difftool(
        &self,
        tool: &str,
        path: &str,
        untracked: bool,
    ) -> Result<(), GitError> {
        if untracked {
            return self.run_difftool(tool, &["--no-index", "--", "/dev/null", path], true);
        }
        let base = self.diff_base_oid()?;
        self.run_difftool(tool, &[base.as_str(), "--no-renames", "--", path], false)
    }

    /// 与提交详情一致，合并提交比较第一父提交，根提交比较空树。
    pub fn open_commit_difftool(
        &self,
        tool: &str,
        commit: &str,
        path: Option<&str>,
        ignore_whitespace: bool,
    ) -> Result<(), GitError> {
        let details = self.commit_details(commit)?;
        let base = match details.parents.first() {
            Some(parent) => parent.clone(),
            None => self.empty_tree_oid()?,
        };
        self.open_comparison_difftool(tool, &base, Some(&details.sha), path, ignore_whitespace)
    }

    pub fn open_comparison_difftool(
        &self,
        tool: &str,
        base: &str,
        target: Option<&str>,
        path: Option<&str>,
        ignore_whitespace: bool,
    ) -> Result<(), GitError> {
        let mut args = Vec::new();
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(base);
        args.extend(target);
        args.push("--");
        args.extend(path);
        self.run_difftool(tool, &args, false)
    }

    fn run_difftool(&self, tool: &str, arguments: &[&str], no_index: bool) -> Result<(), GitError> {
        let tool = match tool {
            "filemerge" => "--tool=opendiff",
            "kaleidoscope" => "--extcmd=ksdiff --wait",
            _ => return Ok(()),
        };
        let mut args = vec![
            "--literal-pathspecs",
            "difftool",
            "--no-prompt",
            "--trust-exit-code",
            tool,
        ];
        args.extend_from_slice(arguments);
        if no_index {
            self.run_git_allow_exit_code(&args, 1)?;
        } else {
            self.run_git(&args)?;
        }
        Ok(())
    }

    /// 比较两个 tree-ish 端点；`from` 为空时以 `to` 为基准比较当前工作区。
    ///
    /// 需要原始文本时用返回值的 [`Patch::raw`]。
    pub fn diff_between(&self, from: &str, to: &str) -> Result<Patch, GitError> {
        return self.diff_between_with_whitespace(from, to, false);
    }

    /// 比较两个 revision/tree-ish 端点，可选择忽略空白变化。
    pub fn diff_between_with_whitespace(
        &self,
        from: &str,
        to: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        if from.is_empty() {
            return self.diff_worktree_with_whitespace(to, ignore_whitespace);
        }
        let mut args = vec!["diff", "--no-color"];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(from);
        args.push(to);
        return self.patch_with_full_context(&args);
    }

    /// Merge base for two commits. Unrelated histories return `Ok(None)`.
    pub fn merge_base(&self, left: &str, right: &str) -> Result<Option<String>, GitError> {
        let output = match self.run_git(&["merge-base", left, right]) {
            Ok(output) => output,
            Err(GitError::CommandFailed { code: Some(1), .. }) => return Ok(None),
            Err(error) => return Err(error),
        };
        return Ok(Some(String::from_utf8_lossy(&output).trim().to_string()));
    }

    /// Compare two tree-ish endpoints directly (2-dot semantics).
    pub fn diff_trees_with_whitespace(
        &self,
        base: &str,
        target: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        return self.diff_between_with_whitespace(base, target, ignore_whitespace);
    }

    /// Compare a commit or ref with the current working tree, including staged and unstaged
    /// tracked changes. Git's regular `diff <revision>` does not include untracked files.
    pub fn diff_worktree_with_whitespace(
        &self,
        revision: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        let mut args = vec!["diff", "--no-color"];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(revision);
        return self.patch_with_full_context(&args);
    }

    /// 某个提交里单个文件的补丁。
    ///
    /// 需要原始文本时用返回值的 [`Patch::raw`]。
    pub fn patch_for_path(&self, sha: &str, path: &str) -> Result<Patch, GitError> {
        return self.patch_for_path_with_whitespace(sha, path, false);
    }

    /// 某个提交里单个文件的补丁，可选择忽略空白变化。
    pub fn patch_for_path_with_whitespace(
        &self,
        sha: &str,
        path: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        return self.show_commit_patch(sha, Some(path), ignore_whitespace);
    }

    /// 一个提交的补丁文本（不含 commit 头）。
    ///
    /// 需要原始文本时用返回值的 [`Patch::raw`]。
    pub fn patch(&self, sha: &str) -> Result<Patch, GitError> {
        return self.patch_with_whitespace(sha, false);
    }

    /// 某个提交相对于其第一父提交的补丁；根提交与空 tree 比较。
    ///
    /// Git 默认可能以 combined diff 显示 merge commit，这里固定第一父提交语义。
    pub fn patch_with_whitespace(
        &self,
        sha: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        return self.show_commit_patch(sha, None, ignore_whitespace);
    }

    fn show_commit_patch(
        &self,
        sha: &str,
        path: Option<&str>,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        let mut args = vec![
            "show",
            "--no-color",
            "--patch",
            "--format=",
            "--root",
            "--diff-merges=first-parent",
        ];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(sha);
        if let Some(path) = path {
            args.push("--");
            args.push(path);
        }
        return self.patch_with_full_context(&args);
    }

    /// 某个文件的工作区 diff：`staged` 为真时读暂存区（`--cached`）。
    ///
    /// 需要原始文本时用返回值的 [`Patch::raw`]。
    pub fn file_diff(&self, path: &str, staged: bool) -> Result<Patch, GitError> {
        return self.file_diff_with_whitespace(path, staged, false);
    }

    /// 某个文件的工作区 diff，可选择忽略纯空白差异。
    pub fn file_diff_with_whitespace(
        &self,
        path: &str,
        staged: bool,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        let mut args = vec!["diff", "--no-color"];
        if staged {
            args.push("--cached");
        }
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push("--");
        args.push(path);
        return self.patch_with_full_context(&args);
    }

    /// 相对 HEAD（或空树）的单文件完整工作区差异，包含已暂存与未暂存改动。
    pub fn file_diff_from_head_with_whitespace(
        &self,
        path: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        let base = self.diff_base_oid()?;
        let mut args = vec!["diff", "--no-color", "--no-renames"];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(base.as_str());
        args.push("--");
        args.push(path);
        return self.patch_with_full_context(&args);
    }

    /// 相对 HEAD（或空树）的单文件暂存区补丁原文，用于比较暂存行，不额外读取全文上下文。
    pub fn staged_file_patch_from_head_with_whitespace(
        &self,
        path: &str,
        ignore_whitespace: bool,
    ) -> Result<String, GitError> {
        let base = self.diff_base_oid()?;
        let mut args = vec!["diff", "--no-color", "--no-renames", "--cached"];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.push(base.as_str());
        args.push("--");
        args.push(path);
        let output = self.run_git(&args)?;
        return Ok(String::from_utf8_lossy(&output).to_string());
    }

    /// 未跟踪文件相对空文件的差异。
    pub fn untracked_file_diff_with_whitespace(
        &self,
        path: &str,
        ignore_whitespace: bool,
    ) -> Result<Patch, GitError> {
        let mut args = vec!["diff", "--no-index", "--no-color", "--no-renames"];
        if ignore_whitespace {
            args.push("--ignore-all-space");
        }
        args.extend(["--", "/dev/null", path]);
        return self.patch_with_full_context_allowed(&args, Some(1));
    }

    /// 统计 HEAD 到工作区的全部变更，并补上 Git diff 默认排除的未跟踪文件。
    pub fn numstat_worktree_from_head(&self) -> Result<Vec<DiffStat>, GitError> {
        let base = self.diff_base_oid()?;
        let output = self.run_git(&["diff", "--numstat", "--no-renames", "-z", base.as_str()])?;
        let mut stats = parse_numstat_z(&output);

        let output = self.run_git(&["ls-files", "--others", "--exclude-standard", "-z"])?;
        for path in output
            .split(|byte| *byte == 0)
            .filter(|path| !path.is_empty())
        {
            let path = String::from_utf8_lossy(path).to_string();
            let diff = self.run_git_allow_exit_code(
                &[
                    "diff",
                    "--no-index",
                    "--numstat",
                    "-z",
                    "--",
                    "/dev/null",
                    path.as_str(),
                ],
                1,
            )?;
            let Some(mut stat) = parse_numstat_z(&diff).into_iter().next() else {
                continue;
            };
            stat.status = 'A';
            stat.path = path;
            stats.push(stat);
        }
        return Ok(stats);
    }

    fn diff_base_oid(&self) -> Result<String, GitError> {
        if let Some(head) = self.head_oid() {
            return Ok(head);
        }
        self.empty_tree_oid()
    }

    fn empty_tree_oid(&self) -> Result<String, GitError> {
        let output = self.run_git(&["hash-object", "-t", "tree", "--", "/dev/null"])?;
        return Ok(String::from_utf8_lossy(&output).trim().to_string());
    }

    /// 保留 Git 默认上下文补丁，并额外读一份足够大上下文的补丁供全文显示。
    pub(crate) fn patch_with_full_context(&self, args: &[&str]) -> Result<Patch, GitError> {
        return self.patch_with_full_context_allowed(args, None);
    }

    fn patch_with_full_context_allowed(
        &self,
        args: &[&str],
        allowed_exit_code: Option<i32>,
    ) -> Result<Patch, GitError> {
        let output = match allowed_exit_code {
            Some(code) => self.run_git_allow_exit_code(args, code)?,
            None => self.run_git(args)?,
        };
        let text = String::from_utf8_lossy(&output).to_string();
        let mut patch = Patch::parse(text.as_str());

        self.attach_preview_files(args, &mut patch);

        let mut full_args = args.to_vec();
        let option_index = if args.first() == Some(&"stash") { 2 } else { 1 };
        full_args.insert(option_index, "--unified=999999999");
        let full_output = match allowed_exit_code {
            Some(code) => self.run_git_full_allow_exit_code(&full_args, code),
            None => self.run_git_full(&full_args),
        };
        if let Ok(output) = full_output {
            patch.full_context = Some(String::from_utf8_lossy(&output).to_string());
        }
        return Ok(patch);
    }

    fn attach_preview_files(&self, args: &[&str], patch: &mut Patch) {
        use domain::diff::{PreviewFile, PreviewSide};

        // 有文本行的文件继续进入文本 Diff。部分文本容器也提供系统预览。
        let has_candidate = patch.files.iter().any(|file| {
            file.additions + file.deletions == 0
                || domain::diff::is_native_preview_container(std::path::Path::new(
                    file.path.trim_end_matches('"'),
                ))
        });
        if !has_candidate {
            return;
        }
        if args.contains(&"--no-index") {
            if let Some(path) = args.last() {
                patch.preview_files.push(PreviewFile {
                    before: None,
                    after: Some(PreviewSide {
                        path: (*path).into(),
                        oid: None,
                    }),
                    worktree_stamp: self.preview_worktree_stamp(path),
                });
            }
            return;
        }
        // NUL 分隔的原始记录提供完整对象 ID 和改名前后的实际路径。
        let option_index = if args.first() == Some(&"stash") { 2 } else { 1 };
        let mut raw = args[..option_index].to_vec();
        raw.extend(["--raw", "--numstat", "--no-abbrev", "-z"]);
        raw.extend(
            args[option_index..]
                .iter()
                .copied()
                .take_while(|arg| *arg != "--")
                .filter(|arg| *arg != "--patch"),
        );
        let separator = args.iter().position(|arg| *arg == "--");
        let requested = separator.and_then(|index| args.get(index + 1)).copied();
        // 限制 show 的 pathspec 会让提交中的改名退化为单边新增或删除。
        if args.first() != Some(&"show")
            && let Some(separator) = separator
        {
            raw.extend_from_slice(&args[separator..]);
        }
        if let Ok(records) = self.run_git_full(&raw) {
            patch.preview_files = preview_records(&records, requested);
            for file in &mut patch.preview_files {
                file.worktree_stamp = file
                    .after
                    .as_ref()
                    .filter(|side| side.oid.is_none())
                    .and_then(|side| self.preview_worktree_stamp(&side.path));
            }
        }
    }

    fn preview_worktree_stamp(&self, path: &str) -> Option<(std::time::SystemTime, u64)> {
        let metadata = std::fs::symlink_metadata(self.root().join(path)).ok()?;
        Some((metadata.modified().ok()?, metadata.len()))
    }

    /// 一个提交改动的文件与行数统计。
    pub fn numstat(&self, sha: &str) -> Result<Vec<DiffStat>, GitError> {
        let output = self.run_git(&[
            "show",
            "--numstat",
            "--no-renames",
            "-z",
            "--format=",
            "--root",
            "--diff-merges=first-parent",
            sha,
        ])?;
        let mut stats = Vec::new();
        for record in output
            .split(|byte| *byte == 0)
            .filter(|record| !record.is_empty())
        {
            let line = String::from_utf8_lossy(record);
            let mut parts = line.splitn(3, '\t');
            let additions = parts.next().unwrap_or("");
            let deletions = parts.next().unwrap_or("");
            let path = parts.next().unwrap_or("");
            stats.push(DiffStat {
                status: 'M',
                path: path.to_string(),
                additions: additions.parse().unwrap_or(0),
                deletions: deletions.parse().unwrap_or(0),
            });
        }
        // name-status 提供真实文件类型，不能从增删行数推断新增或删除（空文件和二进制也有状态）。
        let output = self.run_git(&[
            "show",
            "--name-status",
            "-z",
            "--no-renames",
            "--format=",
            "--root",
            "--diff-merges=first-parent",
            sha,
        ])?;
        let fields = output.split(|byte| *byte == 0).collect::<Vec<_>>();
        for pair in fields.chunks_exact(2) {
            let status = pair[0].first().copied().unwrap_or(b'M') as char;
            let path = String::from_utf8_lossy(pair[1]);
            if let Some(file) = stats.iter_mut().find(|file| file.path == path) {
                file.status = status;
            }
        }
        return Ok(stats);
    }

    /// 工作区或暂存区的逐文件统计；`staged` 为真时读 `--cached`。
    pub fn numstat_section(&self, staged: bool) -> Result<Vec<DiffStat>, GitError> {
        let args: Vec<&str> = if staged {
            vec!["diff", "--numstat", "--cached"]
        } else {
            vec!["diff", "--numstat"]
        };
        let output = self.run_git(&args)?;
        let mut stats = Vec::new();
        for line in String::from_utf8_lossy(&output).lines() {
            let mut parts = line.splitn(3, '\t');
            let additions = parts.next().unwrap_or("");
            let deletions = parts.next().unwrap_or("");
            let path = parts.next().unwrap_or("");
            if path.is_empty() {
                continue;
            }
            stats.push(DiffStat {
                status: 'M',
                path: path.to_string(),
                additions: additions.parse().unwrap_or(0),
                deletions: deletions.parse().unwrap_or(0),
            });
        }

        if !staged {
            let output = self.run_git(&["ls-files", "--others", "--exclude-standard", "-z"])?;
            for path in output
                .split(|byte| *byte == 0)
                .filter(|path| !path.is_empty())
            {
                let path = String::from_utf8_lossy(path).to_string();
                let diff = self.run_git_allow_exit_code(
                    &[
                        "diff",
                        "--no-index",
                        "--numstat",
                        "-z",
                        "--",
                        "/dev/null",
                        path.as_str(),
                    ],
                    1,
                )?;
                let Some(record) = diff.split(|byte| *byte == 0).find(|line| !line.is_empty())
                else {
                    continue;
                };
                let line = String::from_utf8_lossy(record);
                let mut parts = line.splitn(3, '\t');
                let additions = parts.next().unwrap_or("");
                let deletions = parts.next().unwrap_or("");
                if parts.next().is_none() {
                    continue;
                }
                stats.push(DiffStat {
                    status: 'A',
                    path,
                    additions: additions.parse().unwrap_or(0),
                    deletions: deletions.parse().unwrap_or(0),
                });
            }
        }
        return Ok(stats);
    }
}

fn parse_numstat_z(output: &[u8]) -> Vec<DiffStat> {
    let mut stats = Vec::new();
    for record in output
        .split(|byte| *byte == 0)
        .filter(|record| !record.is_empty())
    {
        let mut parts = record.splitn(3, |byte| *byte == b'\t');
        let additions = parts.next().unwrap_or_default();
        let deletions = parts.next().unwrap_or_default();
        let path = parts.next().unwrap_or_default();
        if path.is_empty() {
            continue;
        }
        stats.push(DiffStat {
            status: 'M',
            path: String::from_utf8_lossy(path).to_string(),
            additions: String::from_utf8_lossy(additions).parse().unwrap_or(0),
            deletions: String::from_utf8_lossy(deletions).parse().unwrap_or(0),
        });
    }
    return stats;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::query::testkit::*;

    #[test]
    fn preview_versions_follow_binary_renames_and_worktree_changes() {
        let (_guard, path) = fixture("native-preview", &[("readme", "base\n")], "base");
        let repo = Repo::open(&path).unwrap();
        let old = "旧文件 photo.png";
        let new = "新\t文件 photo.png";
        let bytes = vec![0; 1024 * 1024 + 16];
        std::fs::write(repo.root().join(old), &bytes).unwrap();
        let added = repo
            .untracked_file_diff_with_whitespace(old, false)
            .unwrap();
        let preview = &added.preview_files[0];
        assert!(preview.before.is_none());
        assert_eq!(preview.after.as_ref().unwrap().oid, None);
        run_git(repo.root(), &["add", "--", old]).unwrap();
        run_git(repo.root(), &["commit", "-qm", "add binary"]).unwrap();
        let original = repo.head_oid().unwrap();

        run_git(repo.root(), &["mv", old, new]).unwrap();
        std::fs::write(repo.root().join("readme"), "updated\n").unwrap();
        run_git(repo.root(), &["commit", "-qam", "rename and edit text"]).unwrap();
        let renamed = repo.head_oid().unwrap();
        for patch in [
            repo.patch_for_path(&renamed, new).unwrap(),
            repo.diff_between(&original, &renamed).unwrap(),
        ] {
            let [preview] = patch.preview_files.as_slice() else {
                panic!("{patch:?}")
            };
            let before = preview.before.as_ref().unwrap();
            let after = preview.after.as_ref().unwrap();
            assert_eq!(before.path, old);
            assert_eq!(after.path, new);
            assert_eq!(before.oid, after.oid);
            let output = repo.root().join("streamed");
            repo.stream_snapshot_blob(
                after.oid.as_deref().unwrap(),
                std::fs::File::create(&output).unwrap(),
            )
            .unwrap();
            assert_eq!(std::fs::read(output).unwrap(), bytes);
        }

        std::fs::write(repo.root().join(new), b"\x00modified").unwrap();
        let patch = repo
            .file_diff_from_head_with_whitespace(new, false)
            .unwrap();
        let [preview] = patch.preview_files.as_slice() else {
            panic!("{patch:?}")
        };
        assert!(preview.before.as_ref().unwrap().oid.is_some());
        assert_eq!(preview.after.as_ref().unwrap().oid, None);
        std::fs::remove_file(repo.root().join(new)).unwrap();
        let patch = repo
            .file_diff_from_head_with_whitespace(new, false)
            .unwrap();
        let [preview] = patch.preview_files.as_slice() else {
            panic!("{patch:?}")
        };
        assert!(preview.before.is_some());
        assert!(preview.after.is_none());
    }

    #[test]
    fn external_commit_diff_opened_with_the_first_parent_and_selected_path() {
        let (_guard, path) = fixture(
            "external-diff",
            &[("a.txt", "old\n"), ("b.txt", "other\n")],
            "base",
        );
        let repo = Repo::open(&path).unwrap();
        std::fs::write(repo.root().join("a.txt"), "new\n").unwrap();
        std::fs::write(repo.root().join("b.txt"), "changed\n").unwrap();
        run_git(repo.root(), &["commit", "-q", "-am", "change files"]).unwrap();
        repo.config_set(
            "difftool.opendiff.cmd",
            r#"cat "$LOCAL" "$REMOTE" >> external-observed.txt"#,
        )
        .unwrap();

        let sha = repo.head_oid().unwrap();
        repo.open_commit_difftool("filemerge", &sha, Some("a.txt"), false)
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.root().join("external-observed.txt")).unwrap(),
            "old\nnew\n"
        );
    }

    #[test]
    fn patch_and_numstat_describe_one_commit() {
        let (_guard, path) = fixture("patch", &[("a.txt", "one\n")], "base");
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("a.txt"), "one\ntwo\n").expect("write");
        run_git(repo.root(), &["commit", "-q", "-am", "add line"]).expect("commit");
        let head = repo.log(1, "").expect("log").remove(0);
        let patch = repo.patch(&head.sha).expect("patch");
        assert_eq!(patch.files.len(), 1);
        assert!(patch.lines.iter().any(|line| line.text == "two"));
        // 导出一类的调用方要字节一致的原文，随解析结果一起返回。
        assert!(patch.raw.contains("+two"));
        let stats = repo.numstat(&head.sha).expect("numstat");
        assert_eq!(stats.len(), 1);
        assert_eq!(stats[0].path, "a.txt");
        assert_eq!(stats[0].status, 'M');
        assert_eq!(stats[0].additions, 1);
        assert_eq!(stats[0].deletions, 0);
    }

    #[test]
    fn commit_stats_preserve_empty_binary_and_unicode_file_status() {
        let (_guard, path) = fixture(
            "stat-status",
            &[("deleted.txt", "old\n"), ("modified.txt", "base\n")],
            "base",
        );
        let repo = Repo::open(&path).expect("open");
        std::fs::remove_file(repo.root().join("deleted.txt")).unwrap();
        std::fs::write(repo.root().join("modified.txt"), "base\nmore\n").unwrap();
        std::fs::write(repo.root().join("空文件.txt"), "").unwrap();
        std::fs::write(repo.root().join("binary.dat"), [0, 1, 2]).unwrap();
        run_git(repo.root(), &["add", "-A"]).unwrap();
        run_git(repo.root(), &["commit", "-qm", "status"]).unwrap();
        let stats = repo.numstat("HEAD").unwrap();
        for (path, status) in [
            ("deleted.txt", 'D'),
            ("modified.txt", 'M'),
            ("空文件.txt", 'A'),
            ("binary.dat", 'A'),
        ] {
            assert_eq!(
                stats.iter().find(|file| file.path == path).unwrap().status,
                status
            );
        }
    }

    #[test]
    fn patch_for_path_limits_the_patch_to_one_file() {
        let (_guard, path) = fixture("pathpatch", &[("a.txt", "one\n"), ("b.txt", "x\n")], "base");
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("a.txt"), "one\ntwo\n").expect("write");
        std::fs::write(repo.root().join("b.txt"), "x\ny\n").expect("write");
        run_git(repo.root(), &["commit", "-q", "-am", "two files"]).expect("commit");
        let head = repo.log(1, "").expect("log").remove(0);
        let patch = repo.patch_for_path(&head.sha, "a.txt").expect("patch");
        assert_eq!(patch.files.len(), 1);
        assert_eq!(patch.files[0].path, "a.txt");
        assert!(patch.raw.contains("a.txt"));
        assert!(!patch.raw.contains("b.txt"));
        assert!(patch.raw.contains("+two"));
    }

    #[test]
    fn file_diff_reads_worktree_and_index() {
        let (_guard, path) = fixture("filediff", &[("a.txt", "one\n")], "base");
        let repo = Repo::open(&path).expect("open");
        std::fs::write(repo.root().join("a.txt"), "two\n").expect("write");

        let worktree = repo.file_diff("a.txt", false).expect("worktree diff");
        assert!(!worktree.lines.is_empty());
        assert!(worktree.raw.contains("-one"));
        assert!(worktree.raw.contains("+two"));
        assert!(
            repo.file_diff("a.txt", true)
                .expect("index diff")
                .lines
                .is_empty()
        );

        repo.stage(&["a.txt".to_string()]).expect("stage");
        let staged = repo.file_diff("a.txt", true).expect("index diff");
        assert!(!staged.lines.is_empty());
        assert!(staged.raw.contains("+two"));
        assert!(
            repo.file_diff("a.txt", false)
                .expect("worktree diff")
                .lines
                .is_empty()
        );
    }
}
