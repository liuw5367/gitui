//! 提交历史的操作：选中提交/文件、对比、按 SHA 定位与换筛选条件重载。

use crate::app::session::Tab;
use git::{GitExecutable, LogFilter, Repo};
use std::collections::HashSet;

#[derive(Debug)]
pub(crate) enum CompareFailure {
    IdenticalEndpoints,
    UnrelatedHistories,
    Git,
}

pub(crate) struct CommitSelectionData {
    pub(crate) files: Vec<domain::DiffStat>,
    pub(crate) details: Option<git::CommitDetails>,
}

/// 按 SHA 选中一个提交（reflog 的「在历史中显示」）。
///
/// 当前筛选可能把该提交过滤掉了；找不到时先清空关键字再找一次，仍找不到返回
/// `false`，由界面提示而不是悄悄失败。
pub(crate) fn select_by_sha(tab: &mut Tab, sha: &str) -> bool {
    if let Some(index) = tab.commits.iter().position(|commit| commit.sha == sha) {
        select_commit(tab, index);
        return true;
    }
    let compare_shas = tab
        .compare
        .iter()
        .filter_map(|index| tab.commits.get(*index).map(|commit| commit.sha.clone()))
        .collect::<Vec<_>>();
    if let Ok(repo) = tab.open_repo()
        && let Ok(mut commits) = repo.log_all()
    {
        let refs = repo.refs().unwrap_or_default();
        let graph_commits = commits.clone();
        git::decorate_commit_branch_history(&mut commits, &graph_commits, &refs);
        tab.graph_commits = crate::app::session::compact_graph(graph_commits, &commits);
        tab.commits = commits.into();
        tab.refs = refs;
        tab.filter = LogFilter::default();
        tab.compare = compare_shas
            .iter()
            .filter_map(|sha| tab.commits.iter().position(|commit| commit.sha == *sha))
            .collect();
    }
    if let Some(index) = tab.commits.iter().position(|commit| commit.sha == sha) {
        select_commit(tab, index);
        return true;
    }
    return false;
}

/// 引用导航按 SHA 选择目标。调用方只在目标被已应用条件隐藏时传入空筛选。
pub(crate) fn select_reference_sha(tab: &mut Tab, sha: &str, filter: &LogFilter) -> bool {
    let compare_shas = tab
        .compare
        .iter()
        .filter_map(|index| tab.commits.get(*index).map(|commit| commit.sha.clone()))
        .collect::<Vec<_>>();
    let compare_refs_active = tab.compare_base.is_some() && tab.compare_target.is_some();
    let compare_refs_patch = tab.patch.clone();
    let Ok(repo) = tab.open_repo() else {
        return false;
    };
    // 引用导航必须跨所有分支定位。关键字留给表格处理，目标会作为当前选中行滚入视口。
    let mut all_branches_filter = filter.clone();
    all_branches_filter.reference = None;
    all_branches_filter.references.clear();
    all_branches_filter.query.clear();
    let Ok(mut commits) = repo.log_history(&all_branches_filter) else {
        return false;
    };
    let mut graph_commits = repo
        .log_history_graph(&all_branches_filter)
        .unwrap_or_else(|_| commits.clone());
    let mut required_shas = compare_shas.clone();
    required_shas.push(sha.to_string());
    if required_shas
        .iter()
        .any(|required| !commits.iter().any(|commit| commit.sha == *required))
    {
        let Ok(all_commits) = repo.log_all() else {
            return false;
        };
        if required_shas
            .iter()
            .any(|required| !all_commits.iter().any(|commit| commit.sha == *required))
        {
            return false;
        }
        let mut order_by_sha = std::collections::HashMap::with_capacity(all_commits.len());
        for (order, commit) in all_commits.iter().enumerate() {
            order_by_sha.insert(commit.sha.clone(), order);
        }
        for commit in &all_commits {
            if required_shas.iter().any(|required| *required == commit.sha)
                && !commits.iter().any(|existing| existing.sha == commit.sha)
            {
                commits.push(commit.clone());
            }
        }
        graph_commits = all_commits;
        commits.sort_by_key(|commit| order_by_sha.get(&commit.sha).copied().unwrap_or(usize::MAX));
    }
    let refs = repo.refs().unwrap_or_default();
    git::decorate_commit_branch_history(&mut commits, &graph_commits, &refs);
    tab.graph_commits = crate::app::session::compact_graph(graph_commits, &commits);
    tab.commits = commits.into();
    tab.refs = refs;
    tab.compare = compare_shas
        .iter()
        .filter_map(|sha| tab.commits.iter().position(|commit| commit.sha == *sha))
        .collect();
    tab.filter = filter.clone();
    tab.filter.reference = None;
    tab.filter.references.clear();
    if let Some(index) = tab.commits.iter().position(|commit| commit.sha == sha) {
        select_commit(tab, index);
        if tab.compare.len() >= 2 {
            tab.patch = compare_patch(tab).unwrap_or_default();
        } else if compare_refs_active {
            tab.patch = compare_refs_patch;
        }
        return true;
    }
    return false;
}

/// 立即更新选中态并清掉上一条提交的数据；返回待加载的 SHA 与短 SHA。
pub(crate) fn prepare_commit_selection(tab: &mut Tab, index: usize) -> Option<(String, String)> {
    if index >= tab.commits.len() {
        return None;
    }
    let sha = tab.commits[index].sha.clone();
    let short = tab.commits[index].short.clone();
    tab.selected = Some(index);
    tab.show_commit_diff = false;
    tab.selected_file = None;
    tab.file_patch = None;
    tab.patch = domain::diff::Patch::default();
    tab.files.clear();
    tab.details = None;
    tab.error = None;
    clear_blame(tab);
    return Some((sha, short));
}

/// 在线程中读取提交补丁、文件统计与完整信息。
pub(crate) fn load_commit_selection(
    path: &str,
    executable: &GitExecutable,
    sha: &str,
    short: &str,
) -> Result<CommitSelectionData, String> {
    let repo = match Repo::open_with_executable(path, executable) {
        Ok(repo) => repo,
        Err(error) => {
            log::warn!(
                target: "gitui::history",
                "event=commit_select.repo_open_failed commit={} reason={}",
                short,
                error.summary()
            );
            return Err(error.detail());
        }
    };
    return load_commit_selection_from_repo(&repo, sha, short);
}

/// 在线程中复用已打开的仓库句柄读取提交文件统计与完整信息。
pub(crate) fn load_commit_selection_from_repo(
    repo: &Repo,
    sha: &str,
    short: &str,
) -> Result<CommitSelectionData, String> {
    let started = std::time::Instant::now();
    log::debug!(
        target: "gitui::history",
        "event=commit_select.start commit={}",
        short
    );
    let files = repo
        .numstat(sha)
        .inspect(|files| {
            log::debug!(
                target: "gitui::history",
                "event=commit_select.numstat_ok commit={} files={}",
                short,
                files.len()
            );
        })
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=commit_select.numstat_failed commit={} reason={}",
                short,
                error.summary()
            );
        })
        .unwrap_or_default();
    let details = repo
        .commit_details(sha)
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=commit_select.details_failed commit={} reason={}",
                short,
                error.summary()
            );
        })
        .ok();
    log::debug!(
        target: "gitui::history",
        "event=commit_select.complete commit={} elapsed_ms={}",
        short,
        started.elapsed().as_millis()
    );
    return Ok(CommitSelectionData { files, details });
}

/// 合并多个提交的文件统计。输入按新提交到旧提交排序，文件状态保留最近一次变更。
pub(crate) fn aggregate_commit_file_stats(
    commits: impl IntoIterator<Item = Vec<domain::DiffStat>>,
) -> Vec<domain::DiffStat> {
    let mut files = std::collections::BTreeMap::<String, domain::DiffStat>::new();
    for commit_files in commits {
        for file in commit_files {
            files
                .entry(file.path.clone())
                .and_modify(|existing| {
                    existing.additions = existing.additions.saturating_add(file.additions);
                    existing.deletions = existing.deletions.saturating_add(file.deletions);
                })
                .or_insert(file);
        }
    }
    return files.into_values().collect();
}

/// 在线程中读取多个提交的文件统计与元信息，并合并重复路径。
pub(crate) fn load_multi_commit_data(
    path: &str,
    executable: &GitExecutable,
    shas: &[String],
) -> Result<(Vec<domain::DiffStat>, Vec<Option<git::CommitDetails>>), String> {
    let repo = Repo::open_with_executable(path, executable).map_err(|error| error.detail())?;
    let mut commit_files = Vec::with_capacity(shas.len());
    let mut details = Vec::with_capacity(shas.len());
    for sha in shas {
        commit_files.push(repo.numstat(sha).map_err(|error| error.detail())?);
        details.push(repo.commit_details(sha).ok());
    }
    return Ok((aggregate_commit_file_stats(commit_files), details));
}

pub(crate) fn apply_commit_selection(tab: &mut Tab, data: CommitSelectionData) {
    tab.files = data.files;
    tab.details = data.details;
    tab.error = None;
}

/// 同步选中提交，供加载期与内部跳转使用。
pub(crate) fn select_commit(tab: &mut Tab, index: usize) {
    let Some((sha, short)) = prepare_commit_selection(tab, index) else {
        return;
    };
    let path = tab.path.clone();
    match load_commit_selection(
        path.as_str(),
        &tab.git_executable,
        sha.as_str(),
        short.as_str(),
    ) {
        Ok(data) => apply_commit_selection(tab, data),
        Err(error) => tab.error = Some(error),
    }
}

/// 显式打开提交补丁并切换中栏；列表选择由命令层异步读取提交数据。
pub(crate) fn show_commit_diff(tab: &mut Tab, index: usize) {
    select_commit(tab, index);
    if let Some(commit) = tab.selected_commit() {
        match tab.open_repo().and_then(|repo| repo.patch(&commit.sha)) {
            Ok(patch) => tab.patch = patch,
            Err(error) => {
                tab.error = Some(error.detail());
                return;
            }
        }
    }
    tab.show_commit_diff = true;
}

/// 返回提交列表；引用对比退出后恢复完整历史，并尽量保留当前选中提交。
pub(crate) fn return_to_history(tab: &mut Tab) {
    let selected_sha = tab.selected_commit().map(|commit| commit.sha.clone());
    if tab.compare_base.is_some() || tab.compare_target.is_some() {
        set_compare_refs(tab, None, None);
    }
    tab.comparing = false;
    tab.compare.clear();
    tab.compare_worktree = false;

    let selected = selected_sha
        .and_then(|sha| tab.commits.iter().position(|commit| commit.sha == sha))
        .or_else(|| tab.selected.filter(|index| *index < tab.commits.len()));
    if let Some(index) = selected {
        select_commit(tab, index);
    } else {
        tab.selected = None;
        tab.show_commit_diff = false;
        tab.selected_file = None;
        tab.file_patch = None;
        tab.patch = domain::diff::Patch::default();
        tab.files.clear();
        tab.details = None;
        clear_blame(tab);
    }
}

/// 清除目录树中的文件选择与对应的只读文件信息。
pub(crate) fn select_file_in_tree(tab: &mut Tab, path: Option<&str>) {
    let Some(path) = path else {
        tab.selected_file = None;
        tab.file_patch = None;
        clear_blame(tab);
        return;
    };
    let Some(index) = tab.files.iter().position(|file| file.path == path) else {
        return;
    };
    let Some(commit) = tab.selected_commit() else {
        return;
    };
    let sha = commit.sha.clone();
    tab.selected_file = Some(index);
    tab.file_patch = None;
    match tab.open_repo() {
        Ok(repo) => {
            let history = repo
                .file_history(path, sha.as_str(), 50)
                .unwrap_or_default();
            load_blame_data(tab, &repo, path, sha.as_str(), history, Some(sha.clone()));
            tab.error = None;
        }
        Err(error) => {
            tab.error = Some(error.detail());
            return;
        }
    }
    // 保留选中提交身份，避免后续依赖可变列表位置重新解释该文件。
    if tab
        .selected_commit()
        .is_none_or(|selected| selected.sha != sha)
    {
        tab.selected_file = None;
    }
}

/// Prepare the Blame / file history page for a commit file or a current worktree file.
pub(crate) fn open_blame(tab: &mut Tab, path: &str, revision: &str, return_mode: crate::Mode) {
    tab.blame_return_mode = Some(return_mode);
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            log::warn!(
                target: "gitui::history",
                "event=blame_open.repo_open_failed reason={}",
                error.summary()
            );
            clear_blame(tab);
            tab.blame_path = path.to_string();
            tab.blame_revision = revision.to_string();
            tab.blame_error = Some(error.detail());
            return;
        }
    };
    let extension = std::path::Path::new(path)
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("");
    let short = revision.chars().take(7).collect::<String>();
    let history = repo
        .file_history(path, revision, 50)
        .inspect(|history| {
            log::debug!(
                target: "gitui::history",
                "event=blame_open.history_ok revision={} extension={} entries={}",
                short,
                extension,
                history.len()
            );
        })
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=blame_open.history_failed revision={} extension={} reason={}",
                short,
                extension,
                error.summary()
            );
        })
        .unwrap_or_default();
    if revision == "HEAD" {
        tab.selected_file = None;
        tab.file_patch = None;
        tab.show_commit_diff = false;
        tab.stash_diff = None;
    }
    load_blame_data(tab, &repo, path, revision, history, None);
}

/// Select a file-history commit and display blame for the file version at that revision.
pub(crate) fn select_blame_history(tab: &mut Tab, sha: &str) {
    let Some(entry) = tab
        .file_history
        .iter()
        .find(|entry| entry.commit.sha == sha)
        .cloned()
    else {
        return;
    };
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            log::warn!(
                target: "gitui::history",
                "event=blame_history_select.repo_open_failed revision={} reason={}",
                sha.chars().take(7).collect::<String>(),
                error.summary()
            );
            tab.blame_error = Some("Could not open repository".to_string());
            return;
        }
    };
    let path = entry.path.clone();
    let revision = entry.commit.sha.clone();
    let history = tab.file_history.clone();
    load_blame_data(
        tab,
        &repo,
        path.as_str(),
        revision.as_str(),
        history,
        Some(revision.clone()),
    );
}

pub(crate) fn focus_blame_commit(tab: &mut Tab, sha: String, line: u32) {
    tab.blame_focus_sha = Some(sha);
    tab.blame_selected_line = Some(line);
}

fn load_blame_data(
    tab: &mut Tab,
    repo: &Repo,
    path: &str,
    revision: &str,
    history: Vec<git::FileHistoryEntry>,
    focus_sha: Option<String>,
) {
    let started = std::time::Instant::now();
    let entry = history.iter().find(|entry| entry.commit.sha == revision);
    let path_at_revision = entry.map_or_else(|| path.to_string(), |entry| entry.path.clone());
    let content_revision = entry
        .filter(|entry| entry.deleted)
        .and_then(|entry| entry.commit.parents.first())
        .cloned()
        .unwrap_or_else(|| revision.to_string());
    let focus_sha = focus_sha
        .or_else(|| entry.map(|entry| entry.commit.sha.clone()))
        .or_else(|| history.first().map(|entry| entry.commit.sha.clone()));
    let extension = std::path::Path::new(path_at_revision.as_str())
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("");
    let short = revision.chars().take(7).collect::<String>();
    log::debug!(
        target: "gitui::history",
        "event=blame_load.start revision={} extension={} history_entries={} content_is_parent={}",
        short,
        extension,
        history.len(),
        content_revision != revision
    );
    let patch = repo
        .patch_for_path(revision, path_at_revision.as_str())
        .inspect(|patch| {
            log::debug!(
                target: "gitui::history",
                "event=blame_load.patch_ok revision={} bytes={} files={} hunks={}",
                short,
                patch.raw.len(),
                patch.files.len(),
                patch
                    .lines
                    .iter()
                    .filter(|line| line.kind == domain::diff::DiffLineKind::Hunk)
                    .count(),
            );
        })
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=blame_load.patch_failed revision={} extension={} reason={}",
                short,
                extension,
                error.summary()
            );
        })
        .unwrap_or_default();
    match repo
        .blame(path_at_revision.as_str(), content_revision.as_str())
        .inspect(|lines| {
            log::debug!(
                target: "gitui::history",
                "event=blame_load.blame_ok revision={} lines={} elapsed_ms={}",
                short,
                lines.len(),
                started.elapsed().as_millis()
            );
        })
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=blame_load.blame_failed revision={} reason={}",
                short,
                error.summary()
            );
        }) {
        Ok(lines) => {
            tab.blame = lines;
            tab.blame_error = None;
        }
        Err(error) => {
            tab.blame.clear();
            tab.blame_error = Some(error.detail());
        }
    }
    tab.blame_path = path_at_revision;
    tab.blame_revision = revision.to_string();
    tab.blame_focus_sha = focus_sha;
    tab.blame_selected_line = None;
    tab.file_history = history;
    tab.blame_show_diff = false;
    tab.blame_patch = patch;
}

pub(crate) fn clear_blame(tab: &mut Tab) {
    tab.blame = Vec::new();
    tab.blame_path.clear();
    tab.blame_revision.clear();
    tab.blame_return_mode = None;
    tab.blame_focus_sha = None;
    tab.blame_selected_line = None;
    tab.blame_show_diff = false;
    tab.blame_patch = domain::diff::Patch::default();
    tab.blame_error = None;
    tab.file_history = Vec::new();
}

/// 当前历史差异的展示补丁。忽略空白只改变 Git 生成的可见差异，调用方仍保留普通补丁
/// 作为复制、导出和统计的数据来源。
pub(crate) fn diff_patch_for_tab(tab: &Tab, ignore_whitespace: bool) -> domain::diff::Patch {
    if tab.compare_range().is_some()
        || (tab.compare_base.is_some() && tab.compare_target.is_some())
        || (tab.compare_worktree && tab.compare_target.is_some())
    {
        return comparison_patch(tab, ignore_whitespace)
            .inspect_err(|error| {
                let reason = match error {
                    CompareFailure::IdenticalEndpoints => "identical_endpoints",
                    CompareFailure::UnrelatedHistories => "unrelated_histories",
                    CompareFailure::Git => "git_error",
                };
                log::warn!(
                    target: "gitui::diff",
                    "event=whitespace_diff.load_failed source=compare reason={}",
                    reason
                );
            })
            .unwrap_or_default();
    }
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            log::warn!(
                target: "gitui::diff",
                "event=whitespace_diff.repo_open_failed reason={}",
                error.summary()
            );
            return domain::diff::Patch::default();
        }
    };
    if let Some((path, _)) = &tab.file_patch
        && let Some(commit) = tab.selected_commit()
    {
        return repo
            .patch_for_path_with_whitespace(commit.sha.as_str(), path.as_str(), ignore_whitespace)
            .inspect_err(|error| {
                log::warn!(
                    target: "gitui::diff",
                    "event=whitespace_diff.load_failed source=file commit={} reason={}",
                    commit.short,
                    error.summary()
                );
            })
            .unwrap_or_default();
    }
    if let Some(commit) = tab.selected_commit() {
        return repo
            .patch_with_whitespace(commit.sha.as_str(), ignore_whitespace)
            .inspect_err(|error| {
                log::warn!(
                    target: "gitui::diff",
                    "event=whitespace_diff.load_failed source=commit commit={} reason={}",
                    commit.short,
                    error.summary()
                );
            })
            .unwrap_or_default();
    }
    return domain::diff::Patch::default();
}

/// History 表格在关键字过滤后显示的原始提交下标；当前选中项始终可见，供引用跳转定位。
pub(crate) fn visible_commit_indices(
    commits: &[domain::Commit],
    query: &str,
    selected: Option<usize>,
) -> Vec<usize> {
    let needle = query.to_lowercase();
    return commits
        .iter()
        .enumerate()
        .filter_map(|(index, commit)| {
            let matches = commit_matches_query(commit, &needle)
                || commit
                    .refs
                    .iter()
                    .any(|reference| reference.to_lowercase().contains(&needle));
            (matches || selected == Some(index)).then_some(index)
        })
        .collect();
}

/// 键盘导航：从 `focus` 行向 `delta` 方向移动；夹紧在可见行首尾，不包裹。
pub(crate) fn keyboard_row(focus: Option<usize>, len: usize, delta: isize) -> Option<usize> {
    if len == 0 {
        return None;
    }
    let start = focus.unwrap_or(0).min(len - 1) as isize;
    return Some((start + delta).clamp(0, len as isize - 1) as usize);
}

/// ⇧ 扩选的行区间（升序）：从锚点行到焦点行，反向移动即收缩。
pub(crate) fn keyboard_range(anchor: usize, focus: usize) -> Vec<usize> {
    let (from, to) = if anchor <= focus {
        (anchor, focus)
    } else {
        (focus, anchor)
    };
    return (from..=to).collect();
}

/// 把 `sha` 加入或移出多选集合。
pub(crate) fn keyboard_toggle(shas: &mut Vec<String>, sha: &str) {
    if let Some(position) = shas.iter().position(|selected| selected == sha) {
        shas.remove(position);
    } else {
        shas.push(sha.to_string());
    }
}

pub(super) fn commit_matches_query(commit: &domain::Commit, needle: &str) -> bool {
    needle.is_empty()
        || commit.message.to_lowercase().contains(needle)
        || commit.summary.to_lowercase().contains(needle)
        || commit.author.to_lowercase().contains(needle)
        || commit.short.contains(needle)
}

/// 选中某个文件并读取它在当前提交里的补丁。
pub(crate) fn select_file(tab: &mut Tab, index: usize) {
    let Some(file_path) = tab.files.get(index).map(|file| file.path.clone()) else {
        return;
    };
    let Some(commit_sha) = tab
        .selected
        .and_then(|commit_index| tab.commits.get(commit_index))
        .map(|commit| commit.sha.clone())
    else {
        return;
    };
    let extension = std::path::Path::new(file_path.as_str())
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("");
    let short = commit_sha.chars().take(7).collect::<String>();
    log::debug!(
        target: "gitui::history",
        "event=file_select.start commit={} extension={}",
        short,
        extension
    );
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            log::warn!(
                target: "gitui::history",
                "event=file_select.repo_open_failed commit={} reason={}",
                short,
                error.summary()
            );
            tab.error = Some(error.detail());
            return;
        }
    };
    match repo
        .patch_for_path(commit_sha.as_str(), file_path.as_str())
        .inspect(|patch| {
            log::debug!(
                target: "gitui::history",
                "event=file_select.patch_ok commit={} bytes={} files={} hunks={}",
                short,
                patch.raw.len(),
                patch.files.len(),
                patch
                    .lines
                    .iter()
                    .filter(|line| line.kind == domain::diff::DiffLineKind::Hunk)
                    .count(),
            );
        })
        .inspect_err(|error| {
            log::warn!(
                target: "gitui::history",
                "event=file_select.patch_failed commit={} reason={}",
                short,
                error.summary()
            );
        }) {
        Ok(patch) => {
            tab.selected_file = Some(index);
            tab.file_patch = Some((file_path.clone(), patch));
            let history = repo
                .file_history(file_path.as_str(), commit_sha.as_str(), 50)
                .inspect(|history| {
                    log::debug!(
                        target: "gitui::history",
                        "event=file_select.history_ok commit={} entries={}",
                        short,
                        history.len()
                    );
                })
                .inspect_err(|error| {
                    log::warn!(
                        target: "gitui::history",
                        "event=file_select.history_failed commit={} reason={}",
                        short,
                        error.summary()
                    );
                })
                .unwrap_or_default();
            load_blame_data(
                tab,
                &repo,
                file_path.as_str(),
                commit_sha.as_str(),
                history,
                Some(commit_sha.clone()),
            );
        }
        Err(error) => tab.error = Some(error.detail()),
    }
}

/// 把第 `index` 个提交加入或移出对比集合。
pub(crate) fn toggle_compare(tab: &mut Tab, index: usize) {
    if index >= tab.commits.len() {
        return;
    }
    if tab.compare_base.is_some() || tab.compare_target.is_some() {
        tab.compare_base = None;
        tab.compare_target = None;
        tab.compare_worktree = false;
    }
    if tab.compare.contains(&index) {
        let Some((first, last)) = tab.compare_range() else {
            tab.compare.clear();
            tab.patch = domain::diff::Patch::default();
            return;
        };
        if first == last {
            tab.compare.clear();
        } else if index == first {
            tab.compare = (first + 1..=last).collect();
        } else if index == last {
            tab.compare = (first..last).collect();
        } else {
            tab.compare = vec![index];
        }
    } else {
        if let Some((first, last)) = tab.compare_range() {
            let low = first.min(index);
            let high = last.max(index);
            tab.compare = (low..=high).collect();
        } else if let Some(first) = tab.compare.first().copied() {
            let low = first.min(index);
            let high = first.max(index);
            tab.compare = (low..=high).collect();
        } else {
            tab.compare = vec![index];
        }
    }
    tab.patch = compare_patch(tab).unwrap_or_default();
}

/// Compare 的实际补丁。提交与引用使用相同端点语义；工作区模式以右端引用为基准。
pub(crate) fn comparison_patch(
    tab: &Tab,
    ignore_whitespace: bool,
) -> Result<domain::diff::Patch, CompareFailure> {
    let repo = tab.open_repo().map_err(|_| CompareFailure::Git)?;
    let (base, target) = comparison_endpoints(&repo, tab)?;
    match target {
        Some(target) => repo.diff_trees_with_whitespace(&base, &target, ignore_whitespace),
        None => repo.diff_worktree_with_whitespace(&base, ignore_whitespace),
    }
    .map_err(|_| CompareFailure::Git)
}

fn comparison_endpoints(
    repo: &Repo,
    tab: &Tab,
) -> Result<(String, Option<String>), CompareFailure> {
    let (base, target) = comparison_inputs(tab).ok_or(CompareFailure::Git)?;
    let Some(target) = target else {
        return repo
            .resolve_commit(&base)
            .map(|base| (base, None))
            .map_err(|_| CompareFailure::Git);
    };
    resolve_comparison(repo, &base, &target, tab.compare_three_dot)
}

fn comparison_inputs(tab: &Tab) -> Option<(String, Option<String>)> {
    if tab.compare_worktree {
        return Some((tab.compare_target.clone()?, None));
    }
    if let (Some(base), Some(target)) = (&tab.compare_base, &tab.compare_target) {
        return Some((base.clone(), Some(target.clone())));
    }
    let (newer, older) = tab.compare_range()?;
    Some((
        tab.commits.get(older)?.sha.clone(),
        Some(tab.commits.get(newer)?.sha.clone()),
    ))
}

fn resolve_comparison(
    repo: &Repo,
    base: &str,
    target: &str,
    three_dot: bool,
) -> Result<(String, Option<String>), CompareFailure> {
    let base = repo.resolve_commit(base).map_err(|_| CompareFailure::Git)?;
    let target = repo
        .resolve_commit(target)
        .map_err(|_| CompareFailure::Git)?;
    if base == target {
        return Err(CompareFailure::IdenticalEndpoints);
    }
    let base = if three_dot {
        repo.merge_base(base.as_str(), target.as_str())
            .map_err(|_| CompareFailure::Git)?
            .ok_or(CompareFailure::UnrelatedHistories)?
    } else {
        base
    };
    Ok((base, Some(target)))
}

#[derive(Clone)]
pub(crate) struct HistoryDiffToolTarget {
    path: String,
    executable: git::GitExecutable,
    input: HistoryDiffToolInput,
}

#[derive(Clone)]
enum HistoryDiffToolInput {
    Commit {
        sha: String,
        file: Option<String>,
    },
    Compare {
        base: String,
        target: Option<String>,
        three_dot: bool,
    },
}

impl HistoryDiffToolTarget {
    pub(crate) fn from_tab(tab: &Tab, compare: bool) -> Option<Self> {
        let input = if compare {
            let (base, target) = comparison_inputs(tab)?;
            HistoryDiffToolInput::Compare {
                base,
                target,
                three_dot: tab.compare_three_dot,
            }
        } else {
            HistoryDiffToolInput::Commit {
                sha: tab.selected_commit()?.sha.clone(),
                file: tab.file_patch.as_ref().map(|(path, _)| path.clone()),
            }
        };
        Some(Self {
            path: tab.path.clone(),
            executable: tab.git_executable.clone(),
            input,
        })
    }

    pub(crate) fn open(&self, tool: &str, ignore_whitespace: bool) -> Result<(), String> {
        let repo = Repo::open_with_executable(&self.path, &self.executable)
            .map_err(|error| error.detail())?;
        match &self.input {
            HistoryDiffToolInput::Commit { sha, file } => {
                repo.open_commit_difftool(tool, sha, file.as_deref(), ignore_whitespace)
            }
            HistoryDiffToolInput::Compare {
                base,
                target,
                three_dot,
            } => {
                let (base, target) = if let Some(target) = target {
                    resolve_comparison(&repo, base, target, *three_dot)
                        .map_err(|error| format!("{error:?}"))?
                } else {
                    (
                        repo.resolve_commit(base)
                            .map_err(|_| format!("{:?}", CompareFailure::Git))?,
                        None,
                    )
                };
                repo.open_comparison_difftool(
                    tool,
                    &base,
                    target.as_deref(),
                    None,
                    ignore_whitespace,
                )
            }
        }
        .map_err(|error| error.detail())
    }
}

/// Commit comparison patch. Fewer than two selected commits means no range.
pub(crate) fn compare_patch(tab: &Tab) -> Option<domain::diff::Patch> {
    tab.compare_range()?;
    return comparison_patch(tab, false).ok();
}

/// 设置对比引用端点；空值可用于先选一个端点，两个端点都空时退出比较。
pub(crate) fn set_compare_refs(tab: &mut Tab, base: Option<String>, target: Option<String>) {
    if base.is_none() && target.is_none() {
        // 任一端为空表示退出对比：把历史恢复到当前分支的完整列表。
        tab.compare_base = None;
        tab.compare_target = None;
        tab.compare_worktree = false;
        let filter = tab.filter.clone();
        let mut refreshed = crate::app::session::load_tab_with_executable(
            tab.path.as_str(),
            &filter,
            &tab.git_executable,
        );
        tab.commits = std::mem::take(&mut refreshed.data.commits);
        tab.graph_commits = std::mem::take(&mut refreshed.data.graph_commits);
        tab.selected = refreshed.selected;
        tab.patch = std::mem::take(&mut refreshed.data.patch);
        tab.files = std::mem::take(&mut refreshed.data.files);
        tab.details = std::mem::take(&mut refreshed.data.details);
        clear_blame(tab);
        tab.selected_file = None;
        tab.file_patch = None;
        tab.compare.clear();
        return;
    }
    let (Some(base), Some(target)) = (base.clone(), target.clone()) else {
        tab.compare_base = base;
        tab.compare_target = target;
        tab.compare.clear();
        tab.show_commit_diff = false;
        tab.patch = domain::diff::Patch::default();
        tab.selected_file = None;
        tab.file_patch = None;
        if tab.compare_target.is_none() {
            tab.compare_worktree = false;
        }
        return;
    };
    let repo = match tab.open_repo() {
        Ok(repo) => repo,
        Err(error) => {
            tab.error = Some(error.detail());
            return;
        }
    };
    match repo.commits_between(base.as_str(), target.as_str()) {
        Ok(mut commits) => {
            let graph_commits = repo
                .log_all()
                .unwrap_or_else(|_| tab.commits.as_ref().clone());
            let refs = repo.refs().unwrap_or_default();
            git::decorate_commit_branch_history(&mut commits, &graph_commits, &refs);
            tab.commits = commits.into();
            tab.refs = refs;
            tab.compare.clear();
            tab.show_commit_diff = false;
            tab.compare_worktree = false;
            tab.compare_base = Some(base);
            tab.compare_target = Some(target);
            tab.selected_file = None;
            tab.file_patch = None;
            tab.selected = if tab.commits.is_empty() {
                None
            } else {
                Some(0)
            };
            if let Some(index) = tab.selected {
                select_commit(tab, index);
            } else {
                tab.patch = domain::diff::Patch::default();
                tab.files.clear();
                tab.details = None;
                clear_blame(tab);
            }
            tab.error = None;
        }
        Err(error) => tab.error = Some(error.detail()),
    }
}

/// 换一组筛选条件后重新装载。
pub(crate) fn reload_with_filter(tab: &Tab, filter: &LogFilter, selected_shas: &[String]) -> Tab {
    let mut next = crate::app::session::load_tab_with_executable(
        tab.path.as_str(),
        filter,
        &tab.git_executable,
    );
    next.id = tab.id;
    next.load_id = tab.load_id;
    next.comparing = tab.comparing;
    next.sidebar_collapsed = tab.sidebar_collapsed.clone();
    next.compare_three_dot = tab.compare_three_dot;

    if tab.compare_base.is_some() && tab.compare_target.is_some() {
        let visible_shas = next
            .commits
            .iter()
            .map(|commit| commit.sha.clone())
            .collect::<HashSet<_>>();
        set_compare_refs(
            &mut next,
            tab.compare_base.clone(),
            tab.compare_target.clone(),
        );
        std::sync::Arc::make_mut(&mut next.commits)
            .retain(|commit| visible_shas.contains(&commit.sha));
        next.selected = if next.commits.is_empty() {
            None
        } else {
            Some(0)
        };
        if let Some(index) = next.selected {
            select_commit(&mut next, index);
        } else {
            next.patch = domain::diff::Patch::default();
            next.files.clear();
            next.details = None;
            clear_blame(&mut next);
        }
    } else {
        next.compare_base = tab.compare_base.clone();
        next.compare_target = tab.compare_target.clone();
        next.compare_worktree = tab.compare_worktree;
        next.compare = selected_shas
            .iter()
            .filter_map(|sha| next.commits.iter().position(|commit| commit.sha == *sha))
            .collect();
        if let Some((first, last)) = next.compare_range() {
            next.compare = (first..=last).collect();
            next.patch = compare_patch(&next).unwrap_or_default();
        }
    }
    return next;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::session::load_tab;
    use crate::test_support::TempRepo;
    use git::LogFilter;

    #[test]
    fn filter_reload_preserves_tab_and_request_identity() {
        let repo = TempRepo::new("filter-identity");
        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        tab.load_id = 12345;
        let filter = LogFilter {
            authors: vec!["test@example.com".into()],
            ..Default::default()
        };
        let reloaded = reload_with_filter(&tab, &filter, &[]);
        assert_eq!(reloaded.id, tab.id);
        assert_eq!(reloaded.load_id, 12345);
        assert_eq!(reloaded.filter, filter);
        assert!(!reloaded.loading);
        assert!(!reloaded.commits.is_empty());
    }

    #[test]
    fn commit_selection_defers_patch_until_diff_is_opened() {
        let repo = TempRepo::new("lazy-commit-patch");
        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        select_commit(&mut tab, 0);
        assert!(tab.details.is_some());
        assert!(!tab.files.is_empty());
        assert!(tab.patch.raw.is_empty(), "普通选中不预载完整补丁");
        show_commit_diff(&mut tab, 0);
        assert!(tab.show_commit_diff);
        assert!(tab.patch.raw.contains("diff --git"));
    }

    #[test]
    fn multi_commit_file_stats_sum_paths_and_keep_latest_status() {
        let files = aggregate_commit_file_stats([
            vec![domain::DiffStat {
                status: 'D',
                path: String::from("src/a.rs"),
                additions: 0,
                deletions: 4,
            }],
            vec![domain::DiffStat {
                status: 'A',
                path: String::from("src/a.rs"),
                additions: 4,
                deletions: 0,
            }],
        ]);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].status, 'D');
        assert_eq!(files[0].additions, 4);
        assert_eq!(files[0].deletions, 4);
    }

    #[test]
    fn compare_range_sorts_and_needs_two_commits() {
        let repo = TempRepo::new("compare");
        let path = repo.path.display().to_string();
        // 先造提交，再装载 tab，避免读一次再整体覆盖。
        // 再提交两次，得到三个提交。
        for message in ["second", "third"] {
            std::fs::write(repo.path.join("a.txt"), format!("{message}\n")).expect("write");
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo.path)
                .args(["commit", "-q", "-am", message])
                .status()
                .expect("git");
            assert!(status.success());
        }
        let mut tab = load_tab(&path, &LogFilter::default());
        assert_eq!(tab.commits.len(), 3);

        toggle_compare(&mut tab, 2);
        assert_eq!(tab.compare_range(), None, "一个提交不构成区间");
        toggle_compare(&mut tab, 0);
        assert_eq!(tab.compare_range(), Some((0, 2)));
        assert!(compare_patch(&tab).is_some(), "区间 diff 应可读出");

        toggle_compare(&mut tab, 0);
        assert_eq!(tab.compare_range(), Some((1, 2)), "移出端点后区间收窄");
        toggle_compare(&mut tab, 1);
        assert_eq!(tab.compare_range(), None, "移出最后一个端点后结束比较");
    }

    #[test]
    fn select_by_sha_finds_the_commit_even_when_filtered_out() {
        let repo = TempRepo::new("select-sha");
        let path = repo.path.display().to_string();
        std::fs::write(repo.path.join("a.txt"), "second\n").expect("write");
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&repo.path)
            .args(["commit", "-q", "-am", "second"])
            .status()
            .expect("git");
        assert!(status.success());

        let mut tab = load_tab(&path, &LogFilter::default());
        assert_eq!(tab.commits.len(), 2);
        let oldest = tab.commits[1].sha.clone();

        // 用关键字把列表筛到只剩最新一条，再按 SHA 找最旧那条。
        tab.filter.query = "second".to_string();
        let filtered = load_tab(&path, &tab.filter);
        assert_eq!(filtered.commits.len(), 1, "筛选应只剩一条");
        let mut tab = filtered;
        assert!(
            select_by_sha(&mut tab, oldest.as_str()),
            "应能在清筛选后找到"
        );
        assert_eq!(
            tab.commits
                .get(tab.selected.unwrap_or(0))
                .map(|c| c.sha.clone()),
            Some(oldest)
        );

        // 不存在的 SHA 返回 false，不改变选中。
        assert!(!select_by_sha(
            &mut tab,
            "0000000000000000000000000000000000000000"
        ));
    }

    #[test]
    fn compare_refs_narrows_history_to_the_range() {
        let repo = TempRepo::new("cmp");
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
        run(&["branch", "base"]);
        std::fs::write(repo.path.join("a.txt"), "two\n").expect("write");
        run(&["commit", "-q", "-am", "second"]);
        std::fs::write(repo.path.join("a.txt"), "three\n").expect("write");
        run(&["commit", "-q", "-am", "third"]);

        let mut tab = load_tab(&path, &LogFilter::default());
        assert_eq!(tab.commits.len(), 3);
        set_compare_refs(&mut tab, Some("base".to_string()), Some("main".to_string()));
        assert_eq!(tab.compare_base.as_deref(), Some("base"));
        assert_eq!(tab.compare_target.as_deref(), Some("main"));
        assert_eq!(tab.commits.len(), 2, "base..main 应只含两个提交");
        assert_eq!(tab.commits[0].summary, "third");
        // 选中项随之更新，详情与文件列表跟着刷新。
        assert!(tab.details.is_some());
        assert!(!tab.files.is_empty());

        // 传空表示退出对比，历史恢复。
        set_compare_refs(&mut tab, None, None);
        assert!(tab.compare_base.is_none());
        assert_eq!(tab.commits.len(), 3);
    }

    #[test]
    fn selecting_a_file_fills_blame_and_history() {
        let repo = TempRepo::new("blame");
        let path = repo.path.display().to_string();
        let mut tab = load_tab(&path, &LogFilter::default());
        assert!(!tab.files.is_empty());
        let selected_sha = tab.selected_commit().expect("selected commit").sha.clone();
        select_file(&mut tab, 0);
        assert!(!tab.blame.is_empty(), "选中文件后应有 blame 行");
        assert_eq!(tab.blame[0].text, "one");
        assert!(!tab.file_history.is_empty(), "选中文件后应有文件历史");
        assert_eq!(tab.blame_revision, selected_sha);
        assert_eq!(
            tab.blame_focus_sha.as_deref(),
            Some(tab.file_history[0].commit.sha.as_str())
        );
    }

    #[test]
    fn worktree_blame_keeps_its_return_context_after_history_navigation() {
        let repo = TempRepo::new("blame-return");
        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        let first_sha = tab.commits[0].sha.clone();
        std::fs::write(repo.path.join("a.txt"), "one\ntwo\n").expect("write");
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&repo.path)
            .args(["commit", "-q", "-am", "second"])
            .status()
            .expect("git");
        assert!(status.success());
        tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        open_blame(&mut tab, "a.txt", "HEAD", crate::Mode::Changes);
        assert_eq!(tab.blame_return_mode, Some(crate::Mode::Changes));
        select_blame_history(&mut tab, first_sha.as_str());
        assert_eq!(tab.blame_revision, first_sha);
        assert_eq!(tab.blame_return_mode, Some(crate::Mode::Changes));
    }

    #[test]
    fn blame_history_switches_revision_and_tracks_renamed_paths() {
        let repo = TempRepo::new("blame-rename");
        let first = Repo::open(repo.path.display().to_string().as_str())
            .expect("open")
            .log(1, "")
            .expect("first commit")
            .remove(0);
        let run = |args: &[&str]| {
            let status = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo.path)
                .args(args)
                .status()
                .expect("git");
            assert!(status.success(), "git {:?}", args);
        };
        std::fs::write(repo.path.join("a.txt"), "one\ntwo\n").expect("write");
        run(&["commit", "-q", "-am", "add line"]);
        std::fs::rename(repo.path.join("a.txt"), repo.path.join("renamed.txt")).expect("rename");
        run(&["add", "-A"]);
        run(&["commit", "-q", "-m", "rename file"]);
        std::fs::remove_file(repo.path.join("renamed.txt")).expect("delete");
        run(&["add", "-A"]);
        run(&["commit", "-q", "-m", "delete file"]);

        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        assert_eq!(
            tab.selected_commit().map(|commit| commit.summary.as_str()),
            Some("delete file")
        );
        select_file(&mut tab, 0);
        assert_eq!(
            tab.blame_revision,
            tab.selected_commit().expect("delete commit").sha
        );
        assert_eq!(tab.blame_path, "renamed.txt");
        assert_eq!(
            tab.blame
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            ["one", "two"]
        );

        select_blame_history(&mut tab, first.sha.as_str());
        assert_eq!(tab.blame_revision, first.sha);
        assert_eq!(tab.blame_path, "a.txt");
        assert_eq!(
            tab.blame
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            ["one"]
        );
        assert_eq!(tab.blame_focus_sha.as_deref(), Some(first.sha.as_str()));
        focus_blame_commit(&mut tab, first.sha.clone(), 1);
        assert_eq!(tab.blame_selected_line, Some(1));
        assert_eq!(tab.blame_revision, first.sha);
        assert_eq!(
            tab.selected_commit().map(|commit| commit.summary.as_str()),
            Some("delete file")
        );
    }

    #[test]
    fn selecting_a_file_loads_its_patch_only() {
        let repo = TempRepo::new("file");
        // 同时改动两个文件，第二个提交的 numstat 才有两行。
        std::fs::write(repo.path.join("a.txt"), "one\ntwo\n").expect("write");
        std::fs::write(repo.path.join("b.txt"), "x\n").expect("write");
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&repo.path)
            .args(["add", "-A"])
            .status()
            .expect("git");
        assert!(status.success());
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&repo.path)
            .args(["commit", "-q", "-m", "two files"])
            .status()
            .expect("git");
        assert!(status.success());
        let mut tab = load_tab(&repo.path.display().to_string(), &LogFilter::default());
        assert_eq!(tab.files.len(), 2);
        select_file(&mut tab, 0);
        let (path, patch) = tab.file_patch.clone().expect("file patch");
        assert!(!path.is_empty());
        // 补丁只应包含所选文件，另一个文件不应出现。
        let other = if path == "a.txt" { "b.txt" } else { "a.txt" };
        assert!(!patch.raw.contains(&format!("+++ b/{}", other)));
        assert_eq!(tab.selected_file, Some(0));
    }

    #[test]
    fn keyboard_rows_clamp_to_the_visible_range() {
        assert_eq!(keyboard_row(None, 0, 1), None);
        assert_eq!(keyboard_row(None, 3, 1), Some(1));
        assert_eq!(keyboard_row(None, 3, -1), Some(0));
        assert_eq!(keyboard_row(Some(0), 3, -1), Some(0));
        assert_eq!(keyboard_row(Some(2), 3, 1), Some(2));
        assert_eq!(keyboard_row(Some(9), 3, 1), Some(2));
    }

    #[test]
    fn keyboard_shift_range_extends_and_shrinks_from_the_anchor() {
        assert_eq!(keyboard_range(1, 4), vec![1, 2, 3, 4]);
        assert_eq!(keyboard_range(4, 1), vec![1, 2, 3, 4]);
        assert_eq!(keyboard_range(2, 2), vec![2]);
    }

    #[test]
    fn keyboard_toggle_adds_once_and_removes_the_same_commit() {
        let mut shas = Vec::new();
        keyboard_toggle(&mut shas, "a");
        keyboard_toggle(&mut shas, "b");
        keyboard_toggle(&mut shas, "a");
        assert_eq!(shas, ["b"]);
    }
}
