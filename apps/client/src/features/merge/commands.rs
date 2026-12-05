//! 冲突解决的用例：打开视图、切换冲突文件、接受一侧、标记已解决、继续与放弃。
//!
//! 方法体由原 `Actions` 里的闭包原样搬来，只把捕获的局部变量换成 `self.*`；
//! 这里只调本功能的 `ops` 并更新状态，不写布局。

use super::ops;
use super::state::MergeState;
use crate::features::SessionHandle;
use domain::conflict::Side;
use nsh_core::prelude::*;

#[derive(Clone)]
pub(crate) struct MergeCommands {
    pub(crate) state: MergeState,
    pub(crate) session: SessionHandle,
    /// 成功提示与「放弃」确认框的文案要按当前语言取。
    pub(crate) language: Signal<SharedString>,
    /// 状态栏短提示（标记已解决、操作已继续）。
    pub(crate) notice: Signal<Option<String>>,
}

impl MergeCommands {
    /// 打开冲突视图并载入第一个冲突文件（原 `open_conflict`）。
    pub(crate) fn open_conflict(&self) {
        self.state.files_open.set(false);
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::open_conflict(tab);
            tabs.set(list);
        }
    }

    /// 切换到第 `index` 个冲突文件（原 `select_conflict`）。
    pub(crate) fn select_conflict(&self, index: usize) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::select_conflict(tab, index);
            tabs.set(list);
        }
    }

    /// 前/后一个冲突文件（原 `step_conflict`）。
    pub(crate) fn step_conflict(&self, forward: bool) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::step_conflict(tab, forward);
            tabs.set(list);
        }
    }

    /// 更新 Result 并马上按文件路径保存草稿。
    pub(crate) fn update_result(&self, value: String) {
        let current = self.session.active.get_untracked();
        let mut list = self.session.tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::update_conflict_result(tab, value);
            self.session.tabs.set(list);
        }
    }

    /// 用某一侧填充结果区（原 `apply_side`）。
    pub(crate) fn apply_side(&self, side: Side) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::conflict_take_side(tab, side);
            tabs.set(list);
        }
    }

    /// Replace one conflict-marker block in the selected text result.
    pub(crate) fn apply_conflict_block(&self, index: usize, side: Side) {
        let active = self.session.active.get_untracked();
        let mut tabs = self.session.tabs.get_untracked();
        if let Some(tab) = tabs.get_mut(active)
            && tab
                .conflict_paths
                .get(tab.conflict_index)
                .is_some_and(|path| tab.conflicts.contains(path))
        {
            let result = ops::conflict_result(tab);
            if let Some(next) = super::view::blocks::accept_conflict_block(&result, index, side) {
                ops::update_conflict_result(tab, next);
                self.session.tabs.set(tabs);
            }
        }
    }

    /// 把结果区写回文件并 `git add`（原 `mark_resolved`）。
    pub(crate) fn open_external_merge(&self) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let tool = self
            .session
            .settings
            .with_untracked(|settings| settings.merge_tool.clone());
        if !matches!(tool.as_str(), "filemerge" | "kaleidoscope") {
            return;
        }
        let Some((id, operation, root, executable, sides, before)) = tabs.with_untracked(|tabs| {
            let tab = tabs.get(active.get_untracked())?;
            let path = tab.conflict_paths.get(tab.conflict_index)?;
            let sides = tab
                .conflict_sides
                .as_ref()
                .filter(|sides| &sides.path == path)?;
            if !tab.conflicts.contains(path)
                || tab.conflict_binary
                || sides.ours.is_none()
                || sides.theirs.is_none()
            {
                return None;
            }
            Some((
                tab.id,
                tab.operation,
                tab.path.clone(),
                tab.git_executable.clone(),
                sides.clone(),
                tab.conflict_drafts.get(path).cloned(),
            ))
        }) else {
            return;
        };
        let path = sides.path.clone();
        let expected_sides = sides.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let result = ops::external_merge(&tool, &sides).and_then(|result| {
                if result.is_some() {
                    let repo = git::Repo::open_with_executable(&root, &executable)
                        .map_err(|error| error.detail())?;
                    if repo.operation() != operation
                        || repo.conflict_sides(&sides.path).ok().as_ref() != Some(&sides)
                    {
                        return Ok((None, true));
                    }
                }
                Ok((result, false))
            });
            let _ = sender.send(result);
        });

        let notice = self.notice;
        let language = self.language;
        spawn(async move {
            let result = loop {
                match receiver.try_recv() {
                    Ok(result) => break result,
                    Err(std::sync::mpsc::TryRecvError::Empty) => {
                        timer(std::time::Duration::from_millis(50)).await
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => return,
                }
            };
            let lang = language.get_untracked();
            let changed = || {
                crate::interactions::notify(
                    notice,
                    crate::i18n::t(lang.as_str(), "conflicts.externalChanged"),
                )
            };
            match result {
                Ok((Some(text), false)) => {
                    let mut list = tabs.get_untracked();
                    let Some(tab) = list.iter_mut().find(|tab| tab.id == id) else {
                        return;
                    };
                    let same_selection = tab.conflict_paths.get(tab.conflict_index) == Some(&path);
                    if tab.operation != operation
                        || !tab.conflicts.contains(&path)
                        || tab.conflict_drafts.get(&path) != before.as_ref()
                        || (same_selection && tab.conflict_sides.as_ref() != Some(&expected_sides))
                    {
                        changed();
                        return;
                    }
                    tab.conflict_drafts
                        .insert(path, crate::app::session::ConflictDraft::Text(text));
                    tabs.set(list);
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.externalImported"),
                    );
                }
                Ok((_, true)) => changed(),
                Ok((None, false)) => {}
                Err(error) => {
                    let label = crate::i18n::t(lang.as_str(), "conflicts.externalFailed");
                    crate::interactions::notify(notice, format!("{label}: {error}"));
                }
            }
        });
    }

    pub(crate) fn mark_resolved(&self) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let notice = self.notice;
        let language = self.language;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            let resolved = ops::conflict_result(tab);
            match ops::mark_conflict_resolved(tab, resolved.as_str()) {
                Ok(()) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.marked"),
                    );
                }
                Err(ops::MarkResolvedError::UnresolvedMarkers) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.markersRemain"),
                    );
                }
                Err(ops::MarkResolvedError::BinaryNeedsSide) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.binaryChooseSide"),
                    );
                }
                Err(ops::MarkResolvedError::Git(detail)) => tab.error = Some(detail),
            }
            tabs.set(list);
        }
    }

    /// 继续被冲突打断的操作（原 `continue_op`）。
    pub(crate) fn continue_op(&self) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let notice = self.notice;
        let language = self.language;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            match ops::continue_operation(tab) {
                Ok(_) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "toast.historyDone"),
                    );
                }
                Err(ops::ContinueError::UnresolvedConflicts) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.continueHasConflicts"),
                    );
                }
                Err(ops::ContinueError::PendingDrafts) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.continueHasDrafts"),
                    );
                }
                Err(ops::ContinueError::NoOperation) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "conflicts.noOperation"),
                    );
                }
                Err(ops::ContinueError::OperationChanged) => {
                    let lang = language.get_untracked();
                    crate::interactions::notify(
                        notice,
                        crate::i18n::t(lang.as_str(), "operation.changed"),
                    );
                }
                Err(ops::ContinueError::Git(detail)) => crate::interactions::notify(notice, detail),
            }
            tabs.set(list);
        }
    }

    /// 关闭冲突视图（原 `close_conflict`）。
    pub(crate) fn close_conflict(&self) {
        self.state.files_open.set(false);
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            tab.conflict_open = false;
            tabs.set(list);
        }
    }

    /// 用整份 ours/theirs 解决某个冲突文件（原 `resolve_conflict`）。
    pub(crate) fn resolve_conflict(&self, path: String, ours: bool) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let current = active.get_untracked();
        let mut list = tabs.get_untracked();
        if let Some(tab) = list.get_mut(current) {
            ops::resolve_conflict(tab, path.as_str(), ours);
            tabs.set(list);
        }
    }

    /// 放弃进行中的操作（原 `abort_operation`）：先强确认再 `abort`。
    pub(crate) fn abort_operation(&self) {
        let tabs = self.session.tabs;
        let active = self.session.active;
        let language = self.language;
        let language_now = language.get_untracked();
        let Some((tab_id, expected_operation)) = tabs
            .get_untracked()
            .get(active.get_untracked())
            .map(|tab| (tab.id, tab.operation))
        else {
            return;
        };
        if expected_operation == git::Operation::None {
            return;
        }
        let operation = ops::operation_label(language_now.as_str(), expected_operation);
        let pending = crate::interactions::confirm(
            crate::i18n::with_arguments(
                language_now.as_str(),
                "confirm.abortTitle",
                &[("operation", operation)],
            ),
            crate::i18n::t(language_now.as_str(), "confirm.abortMessage"),
            "abort",
            crate::i18n::t(language_now.as_str(), "confirm.abortAction"),
            crate::i18n::t(language_now.as_str(), "common.cancel"),
            true,
        );
        let notice = self.notice;
        spawn(async move {
            if !pending.await {
                return;
            }
            let mut list = tabs.get_untracked();
            if let Some(tab) = list.iter_mut().find(|tab| tab.id == tab_id) {
                match ops::abort_operation(tab, expected_operation) {
                    Ok(()) => crate::interactions::notify(
                        notice,
                        crate::i18n::t(language.get_untracked().as_str(), "operation.aborted"),
                    ),
                    Err(ops::AbortError::NoOperation) => crate::interactions::notify(
                        notice,
                        crate::i18n::t(
                            language.get_untracked().as_str(),
                            "operation.noLongerActive",
                        ),
                    ),
                    Err(ops::AbortError::OperationChanged) => crate::interactions::notify(
                        notice,
                        crate::i18n::t(language.get_untracked().as_str(), "operation.changed"),
                    ),
                    Err(ops::AbortError::Git(detail)) => {
                        crate::interactions::notify(notice, detail)
                    }
                }
                tabs.set(list);
            }
        });
    }
}
