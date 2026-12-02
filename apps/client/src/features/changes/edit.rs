use std::fmt::Write as _;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct WorktreeEdit {
    root: PathBuf,
    executable: git::GitExecutable,
    path: PathBuf,
    original: Vec<u8>,
    head: Option<String>,
    pub(crate) base: String,
    pub(crate) text: String,
    crlf: bool,
    bom: bool,
}

#[derive(Debug)]
struct DraftSourceChanged(&'static str);

impl std::fmt::Display for DraftSourceChanged {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(self.0)
    }
}

impl std::error::Error for DraftSourceChanged {}

impl WorktreeEdit {
    pub(crate) fn load(
        root: &str,
        executable: &git::GitExecutable,
        path: &str,
    ) -> Result<Self, String> {
        let repo = git::Repo::open_with_executable(root, executable).map_err(|e| e.detail())?;
        let root = repo.root().canonicalize().map_err(|e| e.to_string())?;
        let path = checked_path(&root, &root.join(path)).map_err(|e| e.to_string())?;
        let original = fs::read(&path).map_err(|e| e.to_string())?;
        let bom = original.starts_with(b"\xef\xbb\xbf");
        let bytes = if bom { &original[3..] } else { &original };
        let source = std::str::from_utf8(bytes).map_err(|e| e.to_string())?;
        let text = source.replace("\r\n", "\n");
        let crlf = source.contains("\r\n");
        if text.contains(['\0', '\r']) || (crlf && text.replace('\n', "\r\n") != source) {
            return Err("Unsupported text format".into());
        }
        let relative = path.strip_prefix(&root).map_err(|e| e.to_string())?;
        let head = repo.head_oid();
        let base = match repo.snapshot_entries(head.as_deref().unwrap_or("HEAD")) {
            Ok(entries) => match entries
                .into_iter()
                .find(|entry| Path::new(&entry.path) == relative)
            {
                Some(entry) => match repo.snapshot_content(&entry.oid).map_err(|e| e.detail())? {
                    git::SnapshotContent::Text(text) => text.replace("\r\n", "\n"),
                    _ => return Err("The HEAD version is not text".into()),
                },
                None => String::new(),
            },
            Err(_) if head.is_none() => String::new(),
            Err(error) => return Err(error.detail()),
        };
        Ok(Self {
            root,
            executable: executable.clone(),
            path,
            original,
            head,
            base,
            text,
            crlf,
            bom,
        })
    }

    fn file_changed(&self) -> io::Result<bool> {
        let bytes = checked_path(&self.root, &self.path).and_then(fs::read);
        match bytes {
            Ok(bytes) => Ok(bytes != self.original),
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::NotFound | io::ErrorKind::InvalidInput
                ) =>
            {
                Ok(true)
            }
            Err(error) => Err(error),
        }
    }

    pub(crate) fn save(&self, text: &str) -> io::Result<Self> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = checked_path(&self.root, &self.path)?;
        let normalized = text.replace("\r\n", "\n");
        if normalized.contains(['\0', '\r']) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Unsupported text format",
            ));
        }
        let encoded = if self.crlf {
            normalized.replace('\n', "\r\n")
        } else {
            normalized.clone()
        };
        let mut original = Vec::with_capacity(encoded.len() + if self.bom { 3 } else { 0 });
        if self.bom {
            original.extend_from_slice(b"\xef\xbb\xbf");
        }
        original.extend_from_slice(encoded.as_bytes());
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let temp = path.with_file_name(format!(".gitui-edit-{}-{number}", std::process::id()));
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut output = options.open(&temp)?;
        let result = (|| {
            output.write_all(&original)?;
            output.sync_all()?;
            let root = self.root.to_str().ok_or_else(|| {
                io::Error::new(io::ErrorKind::InvalidInput, "Invalid repository path")
            })?;
            let repo = git::Repo::open_with_executable(root, &self.executable)
                .map_err(|error| io::Error::other(error.detail()))?;
            if repo.root().canonicalize()? != self.root || repo.head_oid() != self.head {
                return Err(io::Error::other(DraftSourceChanged(
                    "The repository HEAD changed since editing began",
                )));
            }
            if self.file_changed()? {
                return Err(io::Error::other(DraftSourceChanged(
                    "The working tree file changed since editing began",
                )));
            }
            output.set_permissions(fs::metadata(&path)?.permissions())?;
            fs::rename(&temp, &path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result.map(|()| Self {
            original,
            text: normalized,
            ..self.clone()
        })
    }
}

fn checked_path(root: &Path, path: &Path) -> io::Result<PathBuf> {
    let resolved = path.canonicalize()?;
    if resolved != path || !resolved.starts_with(root) || !fs::symlink_metadata(path)?.is_file() {
        return Err(io::Error::from(io::ErrorKind::InvalidInput));
    }
    Ok(resolved)
}

use super::commands::ChangesCommands;
use super::ops::{HunkAction, apply_saved_draft_hunk};
use crate::i18n;
use crate::ui::button::{ButtonSize, ButtonVariant, button};
use nsh_core::prelude::*;
use std::sync::Arc;

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Draft {
    source: Arc<WorktreeEdit>,
    text: String,
    saving: bool,
    source_changed: bool,
}

type DraftKey = (u64, String);
pub(crate) type Drafts = Signal<std::collections::BTreeMap<DraftKey, Draft>>;

fn save_on_close(drafts: &[(DraftKey, Draft)]) -> (usize, Option<String>) {
    for (index, (key, draft)) in drafts.iter().enumerate() {
        if let Err(error) = draft.source.save(&draft.text) {
            return (index, Some(format!("{}: {error}", key.1)));
        }
    }
    (drafts.len(), None)
}

pub(crate) fn before_closing(
    session: &crate::features::SessionHandle,
    ids: Option<Vec<u64>>,
    close: impl FnOnce() + 'static,
    cancel: impl FnOnce() + 'static,
) {
    let edits = session.change_drafts;
    let pending = session.closing_drafts;
    let session = session.clone();
    let collect = move || {
        edits.with_untracked(|drafts| {
            drafts
                .iter()
                .filter(|(key, _)| ids.as_ref().is_none_or(|ids| ids.contains(&key.0)))
                .map(|(key, draft)| (key.clone(), draft.clone()))
                .collect::<Vec<_>>()
        })
    };
    let selected = collect();
    if pending.get_untracked() {
        cancel();
        return;
    }
    if selected.is_empty() {
        close();
        return;
    }
    let lang = session.language.get_untracked();
    if selected.iter().any(|(_, draft)| draft.saving) {
        session
            .notice
            .set(Some(i18n::t(lang.as_str(), "diff.closeWhileSaving")));
        cancel();
        return;
    }
    pending.set(true);
    let confirmation = crate::ui::dialog::alert_with_actions(
        i18n::t(lang.as_str(), "diff.closeDraftsTitle"),
        i18n::with_arguments(
            lang.as_str(),
            "diff.closeDraftsDescription",
            &[("count", selected.len().to_string())],
        ),
        vec![
            ("save", i18n::t(lang.as_str(), "diff.saveAndClose")),
            ("discard", i18n::t(lang.as_str(), "diff.discardDrafts")),
        ],
        Some("discard"),
        i18n::t(lang.as_str(), "common.cancel"),
    );
    let owner = session.task_owner.clone();
    owner.run(|| {
        spawn(async move {
            let action = confirmation.await.ok().and_then(|result| result.action);
            if !matches!(action.as_deref(), Some("save" | "discard")) {
                pending.set(false);
                cancel();
                return;
            }
            if collect() != selected {
                pending.set(false);
                session
                    .notice
                    .set(Some(i18n::t(lang.as_str(), "diff.closeDraftsChanged")));
                cancel();
                return;
            }
            if action.as_deref() == Some("discard") {
                edits.update(|drafts| {
                    for (key, _) in &selected {
                        drafts.remove(key);
                    }
                });
                pending.set(false);
                close();
                return;
            }
            let keys: Vec<_> = selected.iter().map(|(key, _)| key.clone()).collect();
            edits.update(|drafts| {
                for key in &keys {
                    drafts.get_mut(key).unwrap().saving = true;
                }
            });
            crate::shared::file_preview::load(
                move || save_on_close(&selected),
                move |(saved, error)| {
                    edits.update(|drafts| {
                        for (index, key) in keys.iter().enumerate() {
                            if index < saved {
                                drafts.remove(key);
                            } else if let Some(draft) = drafts.get_mut(key) {
                                draft.saving = false;
                            }
                        }
                    });
                    pending.set(false);
                    if let Some(error) = error {
                        for tab in keys[..saved]
                            .iter()
                            .map(|key| key.0)
                            .collect::<std::collections::BTreeSet<_>>()
                        {
                            session.refresh_after_repo_write(tab, false);
                        }
                        session.notice.set(Some(i18n::with_arguments(
                            lang.as_str(),
                            "diff.closeDraftsSaveFailed",
                            &[("count", saved.to_string()), ("detail", error)],
                        )));
                        cancel();
                    } else {
                        close();
                    }
                },
            );
        })
    });
}

pub(super) type DraftHunkAction = Arc<dyn Fn(usize, HunkAction)>;
pub(super) type NavigateHunk = crate::ui::diff_surface::InlineNavigation;
#[derive(Clone)]
pub(super) enum DiffTarget {
    Preview,
    Gutter(
        crate::ui::diff_surface::HunkGeometry,
        crate::ui::diff_surface::HunkGutter,
    ),
}
pub(super) type RenderDiff = std::rc::Rc<
    dyn Fn(
        Option<&domain::diff::Patch>,
        bool,
        Option<DraftHunkAction>,
        Option<NavigateHunk>,
        DiffTarget,
    ) -> AnyElement,
>;

/// 第一个变更行在两个缓冲区中的零起始位置。纯插入或删除使用另一侧的边界。
pub(super) fn hunk_editor_lines(hunk: &domain::stage::Hunk) -> (u32, u32) {
    let context = hunk
        .lines
        .iter()
        .take_while(|line| domain::stage::classify(line) == Some(domain::stage::LineKind::Context))
        .count() as u32;
    let (old, new) = (
        hunk.old_start.saturating_sub(1),
        hunk.new_start.saturating_sub(1),
    );
    let empty_side = |prefix| {
        hunk.header
            .split_whitespace()
            .find_map(|range| {
                range
                    .strip_prefix(prefix)?
                    .split_once(',')
                    .map(|(_, count)| count == "0")
            })
            .unwrap_or(false)
    };
    (
        old + context + u32::from(hunk.old_start != 0 && empty_side('-')),
        new + context + u32::from(hunk.new_start != 0 && empty_side('+')),
    )
}

#[cfg(target_os = "macos")]
fn hunk_outline_ranges(hunk: &domain::stage::Hunk) -> [std::ops::Range<usize>; 2] {
    use domain::stage::{LineKind, classify};

    let (head, worktree) = hunk_editor_lines(hunk);
    let mut kinds = hunk
        .lines
        .iter()
        .filter_map(|line| classify(line))
        .peekable();
    while kinds.peek() == Some(&LineKind::Context) {
        kinds.next();
    }
    let (mut seen, mut lengths) = ([0; 2], [0; 2]);
    for kind in kinds {
        seen[0] += usize::from(kind != LineKind::Add);
        seen[1] += usize::from(kind != LineKind::Remove);
        if kind != LineKind::Context {
            lengths = seen;
        }
    }
    let [head, worktree] = [head as usize, worktree as usize];
    [head..head + lengths[0], worktree..worktree + lengths[1]]
}

fn draft_patch(header: &str, before: &str, after: &str) -> domain::diff::Patch {
    use imara_diff::{
        Algorithm, Diff, InternedInput, Interner, Token, UnifiedDiffConfig, UnifiedDiffPrinter,
    };
    struct Printer<'a>(&'a Interner<&'a str>);
    impl Printer<'_> {
        fn line(
            &self,
            mut out: impl std::fmt::Write,
            prefix: char,
            token: Token,
        ) -> std::fmt::Result {
            let line = self.0[token];
            write!(out, "{prefix}{line}")?;
            if !line.ends_with('\n') {
                writeln!(out, "\n\\ No newline at end of file")?;
            }
            Ok(())
        }
    }
    impl UnifiedDiffPrinter for Printer<'_> {
        fn display_header(
            &self,
            mut out: impl std::fmt::Write,
            before: u32,
            after: u32,
            old: u32,
            new: u32,
        ) -> std::fmt::Result {
            writeln!(
                out,
                "@@ -{},{old} +{},{new} @@",
                before + u32::from(old != 0),
                after + u32::from(new != 0)
            )
        }
        fn display_context_token(
            &self,
            out: impl std::fmt::Write,
            token: Token,
        ) -> std::fmt::Result {
            self.line(out, ' ', token)
        }
        fn display_hunk(
            &self,
            mut out: impl std::fmt::Write,
            before: &[Token],
            after: &[Token],
        ) -> std::fmt::Result {
            for &token in before {
                self.line(&mut out, '-', token)?;
            }
            for &token in after {
                self.line(&mut out, '+', token)?;
            }
            Ok(())
        }
    }
    let input = InternedInput::new(before, after);
    let mut diff = Diff::compute(Algorithm::Histogram, &input);
    diff.postprocess_lines(&input);
    let body = diff
        .unified_diff(
            &Printer(&input.interner),
            UnifiedDiffConfig::default(),
            &input,
        )
        .to_string();
    if body.is_empty() {
        return domain::diff::Patch::default();
    }
    domain::diff::Patch::parse(&format!("{header}{body}"))
}

fn visible_draft_patch(
    header: &str,
    before: &str,
    after: &str,
    ignore: bool,
) -> domain::diff::Patch {
    use crate::ui::code_alignment::without_inline_whitespace;
    use domain::stage::{LineKind, Sections, classify};
    if !ignore {
        return draft_patch(header, before, after);
    }
    let normalized = draft_patch(
        header,
        &without_inline_whitespace(before),
        &without_inline_whitespace(after),
    );
    let sections = Sections::parse(&normalized.raw);
    let Some(file) = sections.files.first() else {
        return domain::diff::Patch::default();
    };
    let mut raw = header.to_owned();
    for hunk in &file.hunks {
        writeln!(&mut raw, "{}", hunk.header).unwrap();
        let mut old = before
            .split_inclusive('\n')
            .skip(hunk.old_start.saturating_sub(1) as usize);
        let mut new = after
            .split_inclusive('\n')
            .skip(hunk.new_start.saturating_sub(1) as usize);
        for line in &hunk.lines {
            let (prefix, original) = match classify(line) {
                Some(LineKind::Context) => {
                    new.next();
                    (' ', old.next())
                }
                Some(LineKind::Remove) => ('-', old.next()),
                Some(LineKind::Add) => ('+', new.next()),
                None => continue,
            };
            if let Some(original) = original {
                raw.push(prefix);
                raw.push_str(original);
                if !original.ends_with('\n') {
                    raw.push_str("\n\\ No newline at end of file\n");
                }
            }
        }
    }
    domain::diff::Patch::parse(&raw)
}

pub(super) struct FileEditor {
    pub(super) visible: Memo<bool>,
    pub(super) button: AnyElement,
    pub(super) panel: Box<dyn Fn() -> AnyElement>,
}

pub(super) fn file_editor(
    cmd: &ChangesCommands,
    tab_id: u64,
    path: String,
    patch: Memo<Arc<domain::diff::Patch>>,
    render_diff: RenderDiff,
) -> FileEditor {
    let edits = cmd.state.edits;
    let saved_editor = cmd.state.saved_editor;
    let key = (tab_id, path.clone());
    let loaded = signal(None::<Arc<WorktreeEdit>>);
    let draft_key = key.clone();
    let dirty = computed(move || edits.with(|drafts| drafts.contains_key(&draft_key)));
    let has_document = computed(move || loaded.with(Option::is_some) || dirty.get());
    let split = cmd.diff_state.split;
    let ignore_whitespace = cmd.diff_state.ignore_whitespace;
    #[cfg(target_os = "macos")]
    let diff_options = cmd.diff_state.options;
    let language = cmd.language;
    let notice = cmd.notice;
    let tabs = cmd.session.tabs;
    let review = signal(false);
    let loading = signal(false);
    let failed = signal(false);
    let open_key = key.clone();
    let eligible = computed(move || {
        let textual = patch.with(|patch| {
            patch.preview_files.is_empty()
                && ((ignore_whitespace.get() && patch.raw.is_empty())
                    || patch
                        .lines
                        .iter()
                        .any(|line| line.kind == domain::diff::DiffLineKind::Hunk))
        });
        dirty.get()
            || saved_editor.with(|saved| saved.as_ref() == Some(&open_key))
            || ((textual || has_document.get())
                && tabs.with(|tabs| {
                    tabs.iter().find(|tab| tab.id == tab_id).is_some_and(|tab| {
                        !tab.conflicts.contains(&open_key.1)
                            && tab.changes.iter().any(|entry| {
                                entry.path == open_key.1
                                    && entry.worktree != 'D'
                                    && entry.index != 'D'
                            })
                    })
                }))
    });
    let visible = computed(move || eligible.get() && !review.get());
    let active = computed(move || visible.get() && has_document.get());
    let load_key = key.clone();
    let requested_patch = std::cell::RefCell::new(None::<Arc<domain::diff::Patch>>);
    effect(move || {
        if !eligible.get() || review.get() || failed.get() || dirty.get() || loading.get() {
            return;
        }
        let revision = patch.get();
        if loaded.get_untracked().is_some() && requested_patch.borrow().as_ref() == Some(&revision)
        {
            return;
        }
        let Some((root, executable)) = tabs.with_untracked(|tabs| {
            let tab = tabs.iter().find(|tab| tab.id == tab_id)?;
            Some((tab.path.clone(), tab.git_executable.clone()))
        }) else {
            return;
        };
        let key = load_key.clone();
        let path = key.1.clone();
        requested_patch.replace(Some(revision.clone()));
        loading.set(true);
        crate::shared::file_preview::load(
            move || WorktreeEdit::load(&root, &executable, &path),
            move |result| {
                if !loading.try_set(false) {
                    return;
                }
                if dirty.try_get() != Some(false) || patch.try_get().as_ref() != Some(&revision) {
                    return;
                }
                match result {
                    Ok(source) if eligible.try_get() == Some(true) => {
                        let _ = loaded.try_set(Some(Arc::new(source)));
                    }
                    Ok(_) => {}
                    Err(_) => {
                        let _ = failed.try_set(true);
                    }
                }
            },
        );
    });
    let button_view = when(
        move || eligible.get(),
        move || {
            dynamic(move || {
                let current = active.get();
                let busy = loading.get() || (current && dirty.get());
                button(
                    move || {
                        i18n::t(
                            language.get().as_str(),
                            if current {
                                "diff.reviewWorkingFile"
                            } else {
                                "diff.editWorkingFile"
                            },
                        )
                    },
                    ButtonVariant::Secondary,
                    ButtonSize::Small,
                    busy,
                    move || {
                        review.set(current);
                        if !current {
                            failed.set(false);
                        }
                    },
                )
            })
        },
    )
    .into_element();
    let session = cmd.session.clone();
    let draft_commands = cmd.clone();
    let editor_revision = signal(0_u64);
    let panel = move || {
        let Some(source) = edits
            .with_untracked(|drafts| drafts.get(&key).map(|draft| Arc::clone(&draft.source)))
            .or_else(|| loaded.get_untracked())
        else {
            return view().into_element();
        };
        let get_key = key.clone();
        let diff_key = key.clone();
        let input_key = key.clone();
        let save_key = key.clone();
        let cancel_key = key.clone();
        let busy_key = key.clone();
        let session = session.clone();
        let busy = computed(move || {
            edits.with(|drafts| drafts.get(&busy_key).is_some_and(|draft| draft.saving))
        });
        let conflict_key = key.clone();
        let conflict = computed(move || {
            edits.with(|drafts| {
                drafts.get(&conflict_key).is_some_and(|draft| {
                    draft.source_changed
                        || tabs.with(|tabs| {
                            tabs.iter().find(|tab| tab.id == tab_id).is_some_and(|tab| {
                                tab.head_oid != draft.source.head
                                    || tab.conflicts.contains(&conflict_key.1)
                                    || tab.changes.iter().any(|entry| {
                                        entry.path == conflict_key.1
                                            && (entry.worktree == 'D' || entry.index == 'D')
                                    })
                            })
                        })
                })
            })
        });
        let reloading = signal(false);
        let probe_key = key.clone();
        let probing = signal(false);
        spawn(async move {
            loop {
                timer(std::time::Duration::from_secs(1)).await;
                if probing.try_get() != Some(false) {
                    if probing.try_get().is_none() {
                        break;
                    }
                    continue;
                }
                let Some(source) = edits.with_untracked(|drafts| {
                    let draft = drafts.get(&probe_key)?;
                    (!draft.saving && !draft.source_changed).then(|| draft.source.clone())
                }) else {
                    continue;
                };
                probing.set(true);
                let key = probe_key.clone();
                let checked = source.clone();
                crate::shared::file_preview::load(
                    move || checked.file_changed(),
                    move |result| {
                        if !probing.try_set(false) || !matches!(result, Ok(true)) {
                            return;
                        }
                        edits.update(|drafts| {
                            if let Some(draft) = drafts.get_mut(&key)
                                && !draft.saving
                                && Arc::ptr_eq(&draft.source, &source)
                            {
                                draft.source_changed = true;
                            }
                        });
                    },
                );
            }
        });
        let save_error = signal(None::<String>);
        let save_draft = {
            let save_key = save_key.clone();
            std::rc::Rc::new(move || {
                if conflict.get_untracked() || reloading.get_untracked() {
                    return;
                }
                let Some((source, text)) = edits.with_untracked(|drafts| {
                    let draft = drafts.get(&save_key)?;
                    (!draft.saving).then(|| (Arc::clone(&draft.source), draft.text.clone()))
                }) else {
                    return;
                };
                save_error.set(None);
                edits.update(|drafts| {
                    drafts.get_mut(&save_key).unwrap().saving = true;
                });
                let save_key = save_key.clone();
                let session = session.clone();
                crate::shared::file_preview::load(
                    move || source.save(&text),
                    move |result| match result {
                        Ok(source) => {
                            let _ = loaded.try_set(Some(Arc::new(source)));
                            if session.tabs.with_untracked(|tabs| {
                                tabs.get(session.active.get_untracked()).is_some_and(|tab| {
                                    tab.id == tab_id
                                        && tab
                                            .selected_change
                                            .and_then(|index| tab.changes.get(index))
                                            .is_some_and(|entry| entry.path == save_key.1)
                                })
                            }) {
                                saved_editor.set(Some(save_key.clone()));
                            }
                            edits.update(|drafts| {
                                drafts.remove(&save_key);
                            });
                            session.refresh_after_repo_write(tab_id, false);
                        }
                        Err(error) => {
                            let source_changed = error.kind() == io::ErrorKind::NotFound
                                || error
                                    .get_ref()
                                    .is_some_and(|cause| cause.is::<DraftSourceChanged>());
                            edits.update(|drafts| {
                                if let Some(draft) = drafts.get_mut(&save_key) {
                                    draft.saving = false;
                                    draft.source_changed |= source_changed;
                                }
                            });
                            let detail = error.to_string();
                            let _ = save_error.try_set(Some(detail.clone()));
                            notice.set(Some(detail));
                        }
                    },
                );
            })
        };
        {
            let save_draft = save_draft.clone();
            on_key("mod+s", move |_| save_draft());
        }
        let recover_key = key.clone();
        let reload_draft = move || {
            let key = recover_key.clone();
            let Some(draft) = edits.with_untracked(|drafts| drafts.get(&key).cloned()) else {
                return;
            };
            let lang = language.get_untracked();
            let label = i18n::t(&lang, "diff.reloadDraftSource");
            let confirm = crate::ui::dialog::alert_with_actions(
                label.clone(),
                i18n::t(&lang, "diff.reloadDraftSourceDetails"),
                vec![("reload", label)],
                Some("reload"),
                i18n::t(&lang, "common.cancel"),
            );
            spawn(async move {
                if !matches!(confirm.await, Ok(result) if result.action.as_deref() == Some("reload"))
                    || reloading.try_get() != Some(false)
                    || !edits.with_untracked(|drafts| drafts.get(&key) == Some(&draft))
                {
                    return;
                }
                let root = draft.source.root.clone();
                let executable = draft.source.executable.clone();
                let path = key.1.clone();
                reloading.set(true);
                crate::shared::file_preview::load(
                    move || {
                        WorktreeEdit::load(root.to_str().unwrap_or_default(), &executable, &path)
                    },
                    move |result| {
                        if !reloading.try_set(false)
                            || !edits.with_untracked(|drafts| drafts.get(&key) == Some(&draft))
                        {
                            return;
                        }
                        match result {
                            Ok(source) => {
                                let _ = loaded.try_set(Some(Arc::new(source)));
                                edits.update(|drafts| {
                                    drafts.remove(&key);
                                });
                                editor_revision
                                    .update(|revision| *revision = revision.wrapping_add(1));
                            }
                            Err(error) => notice.set(Some(error)),
                        }
                    },
                );
            });
        };
        let save_controls = dynamic(move || {
            let cancel_key = cancel_key.clone();
            let save_key = save_key.clone();
            let save_draft = save_draft.clone();
            let saving = busy.get();
            let has_draft = edits.with(|drafts| drafts.contains_key(&save_key));
            let conflicted = conflict.get();
            let disabled = saving || reloading.get() || !has_draft;
            let copy_key = save_key.clone();
            let reload_draft = reload_draft.clone();
            let error = save_error.get().filter(|_| has_draft);
            let status = move || {
                let lang = language.get();
                if conflicted {
                    i18n::t(&lang, "diff.draftSourceChanged")
                } else if let Some(detail) = &error {
                    i18n::with_arguments(
                        &lang,
                        "diff.draftSaveFailed",
                        &[("detail", detail.clone())],
                    )
                } else {
                    i18n::t(
                        &lang,
                        if saving {
                            "diff.draftSaving"
                        } else if has_draft {
                            "diff.draftUnsaved"
                        } else {
                            "diff.draftSaved"
                        },
                    )
                }
            };
            view()
                .flex_row()
                .flex_shrink_0()
                .items_center()
                .gap(px(crate::ui::GAP_SM))
                .px(px(crate::ui::GAP_SM))
                .py(px(crate::ui::GAP_XS))
                .border_b_1()
                .border_color(crate::design::line)
                .child(
                    text(status)
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_size(px(crate::ui::META))
                        .text_color(crate::design::text3),
                )
                .when(conflicted, |row| {
                    row.child(button(
                        move || i18n::t(&language.get(), "diff.copyDraft"),
                        ButtonVariant::Secondary,
                        ButtonSize::Small,
                        false,
                        move || {
                            if let Some(text) = edits.with_untracked(|drafts| {
                                drafts.get(&copy_key).map(|draft| draft.text.clone())
                            }) {
                                crate::shared::os::copy_text(notice, language, text);
                            }
                        },
                    ))
                    .child(button(
                        move || i18n::t(&language.get(), "diff.reloadDraftSource"),
                        ButtonVariant::Primary,
                        ButtonSize::Small,
                        disabled,
                        reload_draft,
                    ))
                })
                .when(!conflicted, |row| {
                    row.child(button(
                        move || i18n::t(language.get().as_str(), "diff.discardDraftEdits"),
                        ButtonVariant::Secondary,
                        ButtonSize::Small,
                        disabled,
                        move || {
                            edits.update(|drafts| {
                                drafts.remove(&cancel_key);
                            });
                            save_error.set(None);
                        },
                    ))
                    .child(button(
                        move || i18n::t(language.get().as_str(), "form.save"),
                        ButtonVariant::Primary,
                        ButtonSize::Small,
                        disabled,
                        move || save_draft(),
                    ))
                })
        });
        use crate::ui::code_alignment::{compute_alignment, decorate, visible_changed_lines};
        let saved_source = source.clone();
        let get_text = move || {
            edits.with(|drafts| {
                drafts
                    .get(&get_key)
                    .map(|draft| draft.text.clone())
                    .unwrap_or_else(|| {
                        loaded.with(|loaded| loaded.as_ref().unwrap_or(&saved_source).text.clone())
                    })
            })
        };
        let base = source.base.clone();
        let align = compute_alignment(
            {
                let get_text = get_text.clone();
                move || (base.clone(), get_text(), ignore_whitespace.get())
            },
            |(base, worktree, ignore)| visible_changed_lines(&base, &worktree, ignore),
        );
        let live = {
            let mut header = patch
                .get_untracked()
                .raw
                .lines()
                .take_while(|line| !line.starts_with("@@"))
                .filter(|line| {
                    line.starts_with("diff --git ")
                        || line.starts_with("--- ")
                        || line.starts_with("+++ ")
                })
                .map(|line| format!("{line}\n"))
                .collect::<String>();
            if header.is_empty() {
                let old = format!("a/{path}");
                let new = format!("b/{path}");
                header = if path
                    .bytes()
                    .any(|byte| byte.is_ascii_control() || matches!(byte, b'"' | b'\\'))
                {
                    format!("diff --git {old:?} {new:?}\n--- {old:?}\n+++ {new:?}\n")
                } else {
                    format!("diff --git {old} {new}\n--- {old}\n+++ {new}\n")
                };
            }
            let get_text = get_text.clone();
            let base = source.base.clone();
            compute_alignment(
                move || (base.clone(), get_text(), ignore_whitespace.get()),
                move |(base, worktree, ignore)| {
                    let patch = visible_draft_patch(&header, &base, &worktree, ignore);
                    Some((worktree, ignore, patch))
                },
            )
        };
        let render_diff = render_diff.clone();
        let has_draft = computed(move || edits.with(|drafts| drafts.contains_key(&diff_key)));
        let preview_key = key.clone();
        let draft_commands = draft_commands.clone();
        let preview_text = get_text.clone();
        let head_editor = component_ref::<nsh_base::Editor>();
        let worktree_editor = component_ref::<nsh_base::Editor>();
        #[cfg(target_os = "macos")]
        let native_projection = true;
        #[cfg(target_os = "macos")]
        let (native_head, native_worktree) = (element_ref(), element_ref());
        #[cfg(target_os = "macos")]
        let native_rows = signal(None);
        #[cfg(target_os = "macos")]
        let (head_numbers, worktree_numbers) = (signal(Vec::new()), signal(Vec::new()));
        #[cfg(target_os = "macos")]
        let (head_bands, worktree_bands) = (signal(Vec::new()), signal(Vec::new()));
        #[cfg(target_os = "macos")]
        let native_widths = [signal(0.0), signal(0.0)];
        #[cfg(target_os = "macos")]
        let expanded_folds = signal(Vec::new());
        #[cfg(target_os = "macos")]
        effect(move || {
            if !diff_options.get().fold && !expanded_folds.with_untracked(Vec::is_empty) {
                expanded_folds.set(Vec::new());
            }
        });

        #[cfg(target_os = "macos")]
        let (head_offset, worktree_offset) = (signal(None), signal(None));
        #[cfg(target_os = "macos")]
        if native_projection {
            crate::ui::projected_text::sync_scroll(
                split,
                [
                    (native_head, head_offset),
                    (native_worktree, worktree_offset),
                ],
            );
        }

        crate::ui::code_alignment::sync_diff_editors(
            split,
            [head_editor.clone(), worktree_editor.clone()],
            align,
        );
        let position = signal(None);
        let locate = {
            let head = head_editor.clone();
            let worktree = worktree_editor.clone();
            let base = source.base.clone();
            let text = get_text.clone();
            move |patch: &domain::diff::Patch| -> NavigateHunk {
                let sections = domain::stage::Sections::parse(&patch.raw);
                let head = head.clone();
                let worktree = worktree.clone();
                let count = sections
                    .files
                    .first()
                    .map_or(0, |file| file.hunks.len() as u32);
                let hidden_whitespace = count == 0 && ignore_whitespace.get() && base != text();
                let reveal = Arc::new(move |index| {
                    let Some(hunk) = sections
                        .files
                        .first()
                        .and_then(|file| file.hunks.get(index))
                    else {
                        return;
                    };
                    let (old, new) = hunk_editor_lines(hunk);
                    #[cfg(target_os = "macos")]
                    if native_projection {
                        if split.get_untracked() {
                            native_head.command("revealLine", serde_json::json!(old));
                        }
                        native_worktree.command("revealLine", serde_json::json!(new));
                        return;
                    }
                    for (editor, line) in [(&head, old), (&worktree, new)] {
                        if let Some(api) = editor.api::<nsh_base::EditorApi>() {
                            let last = api.value().split('\n').count().saturating_sub(1) as u32;
                            api.scroll_to_line(line.min(last));
                        }
                    }
                });
                NavigateHunk {
                    position,
                    count,
                    hidden_whitespace,
                    reveal,
                }
            }
        };
        #[cfg(target_os = "macos")]
        let hunk_ranges = computed(move || {
            if !split.get() {
                return Vec::new();
            }
            let ranges = |patch: &domain::diff::Patch| {
                domain::stage::Sections::parse(&patch.raw)
                    .files
                    .first()
                    .map(|file| file.hunks.iter().map(hunk_outline_ranges).collect())
                    .unwrap_or_default()
            };
            if has_draft.get()
                && let Some(ranges) =
                    live.with(|live| live.as_ref().map(|(_, _, patch)| ranges(patch)))
            {
                return ranges;
            }
            patch.with(|patch| ranges(patch))
        });
        #[cfg(target_os = "macos")]
        let hunk_spans = [signal(Vec::new()), signal(Vec::new())];
        #[cfg(target_os = "macos")]
        let hunk_outlines = crate::ui::projected_text::hunk_outlines(hunk_spans);
        let render_for = std::rc::Rc::new(move |target: DiffTarget| {
            let saved_patch = patch.get();
            if !has_draft.get() {
                return render_diff(None, false, None, Some(locate(&saved_patch)), target);
            }
            live.with(|result| {
                let Some((revision, filtered, patch)) = result else {
                    return render_diff(None, true, None, Some(locate(&saved_patch)), target);
                };
                if busy.get()
                    || conflict.get()
                    || *revision != preview_text()
                    || *filtered != ignore_whitespace.get()
                {
                    return render_diff(Some(patch), true, None, Some(locate(patch)), target);
                }
                let key = preview_key.clone();
                let cmd = draft_commands.clone();
                let revision = revision.clone();
                let sections = domain::stage::Sections::parse(&patch.raw);
                let action: DraftHunkAction = Arc::new(move |index, action| {
                    let Some(target) = sections
                        .files
                        .first()
                        .and_then(|file| file.hunks.get(index))
                        .cloned()
                    else {
                        return;
                    };
                    confirm_draft_hunk(&cmd, loaded, key.clone(), revision.clone(), target, action);
                });
                render_diff(
                    Some(patch),
                    false,
                    Some(action),
                    Some(locate(patch)),
                    target,
                )
            })
        });
        let toolbar = {
            let render_for = render_for.clone();
            dynamic(move || render_for(DiffTarget::Preview))
        };
        use crate::ui::diff_surface::{HunkGeometry, HunkGutter};
        let geometry = HunkGeometry::Editor(worktree_editor.clone());
        #[cfg(target_os = "macos")]
        let geometry = if native_projection {
            HunkGeometry::Native(native_worktree, native_rows, hunk_outlines)
        } else {
            geometry
        };
        let gutter = {
            let render_for = render_for.clone();
            let geometry = geometry.clone();
            dynamic(move || {
                let gutter = if cfg!(target_os = "macos") && split.get() {
                    HunkGutter::Stage
                } else {
                    HunkGutter::Both
                };
                render_for(DiffTarget::Gutter(geometry.clone(), gutter))
            })
        };
        let left = {
            let path = path.clone();
            let base = source.base.clone();
            let worktree_editor = worktree_editor.clone();
            #[cfg(target_os = "macos")]
            let native_text = get_text.clone();
            #[cfg(target_os = "macos")]
            let native_lengths = {
                let text = get_text.clone();
                let head = base.split_inclusive('\n').count();
                computed(move || [head, text().split_inclusive('\n').count()])
            };
            move || {
                #[cfg(target_os = "macos")]
                if native_projection {
                    let get = native_text.clone();
                    return editor_column(
                        language,
                        "diff.headVersion",
                        view()
                            .size_full()
                            .relative()
                            .overflow_hidden()
                            .flex_row()
                            .child(view().flex_1().min_w_0().min_h_0().child(
                                crate::ui::projected_text::editor(
                                    native_head,
                                    base.clone(),
                                    path.clone(),
                                    get,
                                    || crate::ui::projected_text::Projection::SplitHead,
                                    || true,
                                    move || {
                                        (
                                            diff_options.get().whitespace,
                                            ignore_whitespace.get(),
                                            diff_options.get().wrap,
                                            diff_options.get().fold,
                                        )
                                    },
                                    expanded_folds,
                                    |_| {},
                                    signal(None),
                                    head_offset,
                                    head_numbers,
                                    head_bands,
                                    hunk_ranges,
                                    hunk_spans[0],
                                    native_widths,
                                    0,
                                    language,
                                    notice,
                                ),
                            ))
                            .child(crate::ui::projected_text::line_number_gutter(
                                native_head,
                                head_numbers,
                                head_bands,
                                Some({
                                    let render_for = render_for.clone();
                                    let geometry = geometry.clone();
                                    // 使用工作区改动的屏幕位置，也能对齐仅新增的段。
                                    dynamic(move || {
                                        render_for(DiffTarget::Gutter(
                                            geometry.clone(),
                                            HunkGutter::Discard,
                                        ))
                                    })
                                    .into_element()
                                }),
                                || true,
                                true,
                            ))
                            .child(crate::ui::code_alignment::native_diff_connectors(
                                head_numbers,
                                worktree_numbers,
                                align,
                                native_lengths,
                                [head_bands, worktree_bands],
                            ))
                            .child(crate::ui::projected_text::hunk_outline(hunk_outlines, true))
                            .into_element(),
                    );
                }
                editor_column(
                    language,
                    "diff.headVersion",
                    view()
                        .size_full()
                        .flex_row()
                        .child(
                            view().flex_1().min_w_0().min_h_0().child(
                                crate::ui::text_input::code_view(path.clone(), base.clone(), "")
                                    .decorations(move || {
                                        align.with(|panes| decorate(&panes[0], false))
                                    })
                                    .component_ref(&head_editor),
                            ),
                        )
                        .child(crate::ui::code_alignment::diff_connectors(
                            [head_editor.clone(), worktree_editor.clone()],
                            align,
                        ))
                        .into_element(),
                )
            }
        };
        let document_lines = {
            let get_text = get_text.clone();
            computed(move || get_text().split('\n').count())
        };
        #[cfg(target_os = "macos")]
        let source_head = source.base.clone();
        let write = std::rc::Rc::new(move |value: &str| {
            let source = loaded.get_untracked().unwrap_or_else(|| source.clone());
            edits.update(|drafts| {
                if value == source.text && loaded.with_untracked(Option::is_some) {
                    drafts.remove(&input_key);
                } else {
                    drafts
                        .entry(input_key.clone())
                        .or_insert_with(|| Draft {
                            source: Arc::clone(&source),
                            text: String::new(),
                            saving: false,
                            source_changed: false,
                        })
                        .text = value.to_string();
                }
            })
        });
        #[cfg(target_os = "macos")]
        let projected = if native_projection {
            let get_text = get_text.clone();
            let write = write.clone();
            Some(
                crate::ui::projected_text::editor(
                    native_worktree,
                    source_head,
                    path.clone(),
                    get_text,
                    move || {
                        if split.get() {
                            crate::ui::projected_text::Projection::SplitWorktree
                        } else {
                            crate::ui::projected_text::Projection::Unified
                        }
                    },
                    move || busy.get() || conflict.get(),
                    move || {
                        (
                            diff_options.get().whitespace,
                            ignore_whitespace.get(),
                            diff_options.get().wrap,
                            diff_options.get().fold,
                        )
                    },
                    expanded_folds,
                    move |value| write(value),
                    native_rows,
                    worktree_offset,
                    worktree_numbers,
                    worktree_bands,
                    hunk_ranges,
                    hunk_spans[1],
                    native_widths,
                    1,
                    language,
                    notice,
                )
                .into_element(),
            )
        } else {
            None
        };
        #[cfg(not(target_os = "macos"))]
        let projected: Option<AnyElement> = None;
        let right = crate::ui::text_input::code_editor(
            path.clone(),
            get_text,
            "",
            move || busy.get() || conflict.get(),
            move |value| write(value),
        )
        .decorations(move || {
            align.with(|panes| {
                crate::ui::code_alignment::worktree_decorations(
                    panes,
                    split.get(),
                    document_lines.get(),
                )
            })
        })
        .component_ref(&worktree_editor);
        view()
            .flex_col()
            .flex_1()
            .min_h_0()
            .child(toolbar)
            .child(save_controls)
            .child(editor_columns(
                split,
                left,
                view()
                    .flex_row()
                    .size_full()
                    .relative()
                    .overflow_hidden()
                    .min_h_0()
                    .child({
                        #[cfg(target_os = "macos")]
                        let gutter = crate::ui::projected_text::line_number_gutter(
                            native_worktree,
                            worktree_numbers,
                            worktree_bands,
                            Some(gutter.into_element()),
                            move || split.get(),
                            false,
                        );
                        gutter
                    })
                    .child(
                        view()
                            .flex_1()
                            .min_w_0()
                            .min_h_0()
                            .child(projected.unwrap_or_else(|| right.into_element())),
                    )
                    .when(cfg!(target_os = "macos"), |body| {
                        #[cfg(target_os = "macos")]
                        let body = body.child(when(
                            move || split.get(),
                            move || crate::ui::projected_text::hunk_outline(hunk_outlines, false),
                        ));
                        body
                    })
                    .into_element(),
                language,
            ))
            .into_element()
    };
    FileEditor {
        visible,
        button: button_view,
        panel: Box::new(move || {
            let panel = panel.clone();
            when(
                move || active.get(),
                move || {
                    let panel = panel.clone();
                    dynamic(move || {
                        editor_revision.get();
                        panel()
                    })
                },
            )
            .otherwise(move || {
                when(
                    move || failed.get(),
                    move || {
                        view()
                            .flex_1()
                            .min_h_0()
                            .flex_col()
                            .items_center()
                            .justify_center()
                            .gap(px(crate::ui::GAP_SM))
                            .child(
                                text(move || i18n::t(&language.get(), "diff.editorLoadFailed"))
                                    .text_size(px(crate::ui::SECONDARY))
                                    .text_color(crate::design::text2),
                            )
                            .child(
                                view()
                                    .flex_row()
                                    .gap(px(crate::ui::GAP_SM))
                                    .child(button(
                                        move || i18n::t(&language.get(), "common.retry"),
                                        ButtonVariant::Primary,
                                        ButtonSize::Small,
                                        false,
                                        move || failed.set(false),
                                    ))
                                    .child(button(
                                        move || i18n::t(&language.get(), "diff.reviewWorkingFile"),
                                        ButtonVariant::Secondary,
                                        ButtonSize::Small,
                                        false,
                                        move || review.set(true),
                                    )),
                            )
                    },
                )
                .otherwise(move || crate::ui::file_preview::status(language, "diff.editorLoading"))
            })
            .into_element()
        }),
    }
}

fn editor_columns(
    split: Signal<bool>,
    head: impl Fn() -> nsh_core::element::View + 'static,
    worktree: AnyElement,
    language: Signal<SharedString>,
) -> nsh_core::element::View {
    view()
        .flex_row()
        .flex_1()
        .min_h_0()
        .child(crate::ui::split::horizontal(vec![
            crate::ui::split::Pane::flex(when(move || split.get(), head))
                .min(120.0)
                .visible(move || split.get()),
            crate::ui::split::Pane::flex(editor_column(language, "diff.workingVersion", worktree))
                .min(120.0),
        ]))
}

fn editor_column(
    language: Signal<SharedString>,
    label: &'static str,
    editor: AnyElement,
) -> nsh_core::element::View {
    view()
        .flex_col()
        .flex_1()
        .min_w_0()
        .min_h_0()
        .child(
            text(move || i18n::t(language.get().as_str(), label))
                .w_full()
                .flex_shrink_0()
                .px(px(crate::ui::GAP_SM))
                .py(px(crate::ui::GAP_XS))
                .text_size(px(crate::ui::META))
                .when(label == "diff.headVersion", |title| title.text_right())
                .text_color(crate::design::text3)
                .bg(crate::design::panel),
        )
        .child(view().flex_1().min_h_0().child(editor))
}

fn confirm_draft_hunk(
    cmd: &ChangesCommands,
    loaded: Signal<Option<Arc<WorktreeEdit>>>,
    key: (u64, String),
    revision: String,
    target: domain::stage::Hunk,
    action: HunkAction,
) {
    let session = cmd.session.clone();
    let tabs = session.tabs;
    let active = session.active;
    let edits = cmd.state.edits;
    let notice = cmd.notice;
    let language = cmd.language;
    let Some(tab) = tabs.with_untracked(|list| list.iter().find(|tab| tab.id == key.0).cloned())
    else {
        return;
    };
    let ignore = cmd.diff_state.ignore_whitespace;
    let filtered = ignore.get_untracked();
    let index_snapshot = || {
        tab.open_repo()
            .map_err(|error| error.detail())
            .and_then(|repo| {
                repo.staged_file_patch_from_head_with_whitespace(&key.1, false)
                    .map_err(|error| error.detail())
            })
    };
    let index_before = match index_snapshot() {
        Ok(index) => index,
        Err(error) => {
            notice.set(Some(error));
            return;
        }
    };
    let lang = language.get_untracked();
    let label = i18n::t(
        lang.as_str(),
        match action {
            HunkAction::Stage => "diff.saveAndStage",
            HunkAction::Unstage => "diff.saveAndUnstage",
            HunkAction::Discard => "diff.saveAndDiscard",
        },
    );
    let confirm = crate::ui::dialog::alert_with_actions(
        label.clone(),
        i18n::t(
            lang.as_str(),
            if action == HunkAction::Discard {
                "diff.saveAndDiscardDetails"
            } else {
                "diff.saveAndStageDetails"
            },
        ),
        vec![("confirm", label)],
        (action == HunkAction::Discard).then_some("confirm"),
        i18n::t(lang.as_str(), "common.cancel"),
    );
    spawn(async move {
        if !matches!(confirm.await, Ok(result) if result.action.as_deref() == Some("confirm")) {
            return;
        }
        let selected = tabs.with_untracked(|list| {
            list.get(active.get_untracked()).is_some_and(|tab| {
                tab.id == key.0
                    && tab
                        .selected_change
                        .and_then(|index| tab.changes.get(index))
                        .is_some_and(|entry| entry.path == key.1)
            })
        });
        if !selected || filtered != ignore.get_untracked() {
            notice.set(Some(i18n::t(lang.as_str(), "changes.hunkChanged")));
            return;
        }
        let Some(draft) = edits.with_untracked(|drafts| {
            drafts
                .get(&key)
                .filter(|draft| !draft.saving && draft.text == revision)
                .cloned()
        }) else {
            notice.set(Some(i18n::t(lang.as_str(), "changes.hunkChanged")));
            return;
        };
        edits.update(|drafts| drafts.get_mut(&key).unwrap().saving = true);
        let path = key.1.clone();
        crate::shared::file_preview::load(
            move || {
                let mut tab = tab;
                let repo = tab.open_repo().map_err(|error| error.detail())?;
                let index = repo
                    .staged_file_patch_from_head_with_whitespace(&path, false)
                    .map_err(|error| error.detail())?;
                if repo.head_oid() != draft.source.head || index != index_before {
                    return Err("changes.hunkChanged".to_string());
                }
                let source = draft
                    .source
                    .save(&draft.text)
                    .map_err(|error| error.to_string())?;
                let action_result = if repo.head_oid() != draft.source.head
                    || !matches!(repo.staged_file_patch_from_head_with_whitespace(&path, false), Ok(index) if index == index_before)
                {
                    Err("changes.hunkChanged".to_string())
                } else {
                    apply_saved_draft_hunk(&mut tab, &path, &target, action, filtered)
                };
                let source = if action == HunkAction::Discard && action_result.is_ok() {
                    WorktreeEdit::load(&tab.path, &tab.git_executable, &path).ok()
                } else {
                    Some(source)
                };
                Ok((source, action_result))
            },
            move |result| match result {
                Ok((source, action_result)) => {
                    let _ = loaded.try_set(source.map(Arc::new));
                    edits.update(|drafts| {
                        drafts.remove(&key);
                    });
                    session.refresh_after_repo_write(key.0, false);
                    if let Err(error) = action_result {
                        let detail = i18n::t(lang.as_str(), &error);
                        notice.set(Some(i18n::with_arguments(
                            lang.as_str(),
                            "diff.savedHunkNotApplied",
                            &[("detail", detail)],
                        )));
                    }
                }
                Err(error) => {
                    edits.update(|drafts| {
                        if let Some(draft) = drafts.get_mut(&key) {
                            draft.saving = false;
                        }
                    });
                    notice.set(Some(i18n::t(lang.as_str(), &error)));
                }
            },
        );
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn hunk_outline_keeps_internal_context_and_trims_outer_context() {
        let patch = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,5 +1,5 @@\n before\n-old1\n+new1\n between\n-old2\n+new2\n after\n@@ -9,3 +9,2 @@\n before\n-deleted\n after\n";
        let sections = domain::stage::Sections::parse(patch);
        let hunks = &sections.files[0].hunks;
        assert_eq!(hunk_outline_ranges(&hunks[0]), [1..4, 1..4]);
        assert_eq!(hunk_outline_ranges(&hunks[1]), [9..10, 9..9]);
    }

    #[test]
    fn hunk_navigation_skips_context_and_anchors_empty_sides() {
        use domain::stage::Hunk;
        let ranged = Hunk {
            header: "@@ -10,2 +14,2 @@".into(),
            old_start: 10,
            new_start: 14,
            lines: vec![" context".into(), "-old".into(), "+new".into()],
        };
        assert_eq!(hunk_editor_lines(&ranged), (10, 14));
        let deletion = Hunk {
            header: "@@ -10,2 +13,0 @@".into(),
            old_start: 10,
            new_start: 13,
            lines: vec!["-old".into(), "-older".into()],
        };
        assert_eq!(hunk_editor_lines(&deletion), (9, 13));
        let first_insertion = Hunk {
            header: "@@ -0,0 +1,1 @@".into(),
            old_start: 0,
            new_start: 1,
            lines: vec!["+first".into()],
        };
        assert_eq!(hunk_editor_lines(&first_insertion), (0, 0));
    }

    #[test]
    fn saving_on_close_stops_at_failed_file_and_keeps_later_files_unchanged() {
        let fixture = crate::test_support::TempRepo::new("close-edits");
        let root = fixture.path.canonicalize().unwrap();
        let repo = git::Repo::open(root.to_str().unwrap()).unwrap();
        let drafts: Vec<_> = ["a.txt", "b.txt", "c.txt"]
            .into_iter()
            .map(|name| {
                let path = root.join(name);
                fs::write(&path, "old\n").unwrap();
                let source = WorktreeEdit::load(
                    repo.root().to_str().unwrap(),
                    &git::GitExecutable::system(),
                    name,
                )
                .unwrap();
                (
                    (1, name.into()),
                    Draft {
                        source: Arc::new(source),
                        text: "new\n".into(),
                        saving: false,
                        source_changed: false,
                    },
                )
            })
            .collect();
        fs::write(root.join("b.txt"), "changed externally\n").unwrap();
        let (saved, error) = save_on_close(&drafts);
        assert_eq!(saved, 1);
        assert!(error.unwrap().starts_with("b.txt:"));
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "new\n");
        assert_eq!(
            fs::read_to_string(root.join("b.txt")).unwrap(),
            "changed externally\n"
        );
        assert_eq!(fs::read_to_string(root.join("c.txt")).unwrap(), "old\n");
    }

    #[component]
    fn EditorLayouts() -> impl IntoElement {
        let split = signal(true);
        let language = signal(SharedString::from("en"));
        let document = signal(String::from("original"));
        let editor = component_ref();
        let insert = editor.clone();
        let inspect = editor.clone();
        let result = signal(String::new());
        let action = |label: &'static str, on_press: Box<dyn Fn()>| {
            button(
                move || label.to_string(),
                ButtonVariant::Secondary,
                ButtonSize::Small,
                false,
                on_press,
            )
        };
        let right = crate::ui::text_input::code_editor(
            "file.txt".into(),
            move || document.get(),
            "",
            || false,
            move |value| document.set(value.into()),
        )
        .component_ref(&editor);
        view()
            .size_full()
            .flex_col()
            .child(action(
                "Edit fixture",
                Box::new(move || {
                    let editor = insert.api::<nsh_base::EditorApi>().unwrap();
                    editor.insert("edited ".into());
                }),
            ))
            .child(action(
                "Toggle layout",
                Box::new(move || split.set(!split.get_untracked())),
            ))
            .child(action(
                "Inspect editor",
                Box::new(move || {
                    let editor = inspect.api::<nsh_base::EditorApi>().unwrap();
                    result.set(format!("{} {}", editor.value(), editor.can_undo()));
                }),
            ))
            .child(text(move || result.get()))
            .child(editor_columns(
                split,
                move || editor_column(language, "diff.headVersion", view().into_element()),
                right.into_element(),
                language,
            ))
    }

    #[test]
    fn switching_layout_keeps_worktree_editor_and_undo_history() {
        use nsh_core::element::Root;
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(Root::of::<
            EditorLayouts,
        >()))
        .unwrap();
        app.wait_for("text:HEAD").unwrap();
        app.press("Edit fixture").unwrap();
        app.press("Toggle layout").unwrap();
        app.press("Inspect editor").unwrap();
        app.wait_for("text:edited original true").unwrap();
        app.press("Toggle layout").unwrap();
        app.wait_for("text:HEAD").unwrap();
        app.press("Inspect editor").unwrap();
        app.wait_for("text:edited original true").unwrap();
    }

    #[test]
    fn ignored_whitespace_keeps_real_hunk_text_and_source_line_numbers() {
        let header = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n";
        let before = "leading space\nkeep\nold value\n";
        let after = " leading\tspace  \nkeep\n  new\tvalue\n";
        let patch = visible_draft_patch(header, before, after, true);
        assert_eq!((patch.files[0].additions, patch.files[0].deletions), (1, 1));
        assert!(
            patch
                .raw
                .contains(" leading space\n keep\n-old value\n+  new\tvalue\n")
        );
        let sections = domain::stage::Sections::parse(&patch.raw);
        assert_eq!(hunk_editor_lines(&sections.files[0].hunks[0]), (2, 2));
        assert!(
            visible_draft_patch(header, " a \n", "a\n", true)
                .raw
                .is_empty()
        );
        assert!(!visible_draft_patch(header, "", " ", true).raw.is_empty());
    }

    #[test]
    fn draft_diff_reports_current_changes_and_clears_when_restored() {
        let header = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n";
        let before = "first\nsecond\n";
        let patch = draft_patch(header, before, "first\nupdated\nnew\n");
        assert_eq!(patch.files[0].path, "a.txt");
        assert_eq!((patch.files[0].additions, patch.files[0].deletions), (2, 1));
        assert!(patch.raw.contains("+updated\n+new\n"));
        assert!(draft_patch(header, before, before).raw.is_empty());
        let no_newline = draft_patch(header, "", "new");
        assert!(
            no_newline
                .raw
                .contains("@@ -0,0 +1,1 @@\n+new\n\\ No newline at end of file\n")
        );
    }

    #[test]
    fn save_preserves_bom_and_crlf_and_refuses_external_changes() {
        let fixture = crate::test_support::TempRepo::new("save-edit");
        let root = fixture.path.canonicalize().unwrap();
        let path = root.join("example.txt");
        fs::write(&path, b"\xef\xbb\xbfprevious\r\n").unwrap();
        let edit = WorktreeEdit::load(
            root.to_str().unwrap(),
            &git::GitExecutable::system(),
            "example.txt",
        )
        .unwrap();
        let root_entries = fs::read_dir(&root).unwrap().count();
        let next = edit.save("next\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfnext\r\n");
        assert!(edit.file_changed().unwrap());
        assert!(!next.file_changed().unwrap());
        assert!(edit.save("stale\n").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfnext\r\n");
        next.save("again\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfagain\r\n");
        assert_eq!(fs::read_dir(&root).unwrap().count(), root_entries);
    }
    #[test]
    fn save_refuses_a_new_head_even_when_the_worktree_file_is_identical() {
        let fixture = crate::test_support::TempRepo::new("draft-head");
        let root = fixture.path.to_str().unwrap();
        let draft = WorktreeEdit::load(root, &git::GitExecutable::system(), "a.txt").unwrap();
        let status = std::process::Command::new("git")
            .current_dir(&fixture.path)
            .args(["commit", "--allow-empty", "-qm", "advance HEAD"])
            .status()
            .unwrap();
        assert!(status.success());
        assert!(
            draft
                .save("draft\n")
                .err()
                .unwrap()
                .to_string()
                .contains("HEAD changed")
        );
        assert_eq!(
            fs::read_to_string(fixture.path.join("a.txt")).unwrap(),
            "one\n"
        );
    }
}
