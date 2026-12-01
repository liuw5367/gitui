use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(PartialEq, Eq)]
pub(crate) struct WorktreeEdit {
    root: PathBuf,
    path: PathBuf,
    original: Vec<u8>,
    pub(crate) base: String,
    pub(crate) text: String,
    crlf: bool,
    bom: bool,
}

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
        let base = match repo.snapshot_entries("HEAD") {
            Ok(entries) => match entries
                .into_iter()
                .find(|entry| Path::new(&entry.path) == relative)
            {
                Some(entry) => match repo.snapshot_content(&entry.oid).map_err(|e| e.detail())? {
                    git::SnapshotContent::Text(text) => text,
                    _ => return Err("The HEAD version is not text".into()),
                },
                None => String::new(),
            },
            Err(_) if repo.head_oid().is_none() => String::new(),
            Err(error) => return Err(error.detail()),
        };
        Ok(Self {
            root,
            path,
            original,
            base,
            text,
            crlf,
            bom,
        })
    }

    pub(crate) fn save(&self, text: &str) -> io::Result<()> {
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
            normalized
        };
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
            if self.bom {
                output.write_all(b"\xef\xbb\xbf")?;
            }
            output.write_all(encoded.as_bytes())?;
            output.sync_all()?;
            if checked_path(&self.root, &path)? != path || fs::read(&path)? != self.original {
                return Err(io::Error::other(
                    "The working tree file changed since editing began",
                ));
            }
            output.set_permissions(fs::metadata(&path)?.permissions())?;
            fs::rename(&temp, &path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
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
use crate::i18n;
use crate::ui::button::{ButtonSize, ButtonVariant, button};
use nsh_core::prelude::*;
use std::sync::Arc;

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Draft {
    source: Arc<WorktreeEdit>,
    text: String,
    saving: bool,
}

pub(super) struct FileEditor {
    pub(super) active: Memo<bool>,
    pub(super) button: AnyElement,
    pub(super) panel: Box<dyn Fn() -> AnyElement>,
}

pub(super) fn file_editor(cmd: &ChangesCommands, tab_id: u64, path: String) -> FileEditor {
    let edits = cmd.state.edits;
    let key = (tab_id, path.clone());
    let active_key = key.clone();
    let active = computed(move || edits.with(|drafts| drafts.contains_key(&active_key)));
    let split = cmd.diff_state.split;
    let language = cmd.language;
    let notice = cmd.notice;
    let tabs = cmd.session.tabs;
    let loading = signal(false);
    let open_key = key.clone();
    let eligible_path = path.clone();
    let eligible = computed(move || {
        split.get()
            && !active.get()
            && tabs.with(|tabs| {
                tabs.iter().find(|tab| tab.id == tab_id).is_some_and(|tab| {
                    !tab.conflicts.contains(&eligible_path)
                        && tab.changes.iter().any(|entry| {
                            entry.path == eligible_path
                                && entry.worktree != 'D'
                                && entry.index != 'D'
                        })
                })
            })
    });
    let button_view = when(
        move || eligible.get(),
        move || {
            let key = open_key.clone();
            button(
                move || i18n::t(language.get().as_str(), "diff.editWorkingFile"),
                ButtonVariant::Secondary,
                ButtonSize::Small,
                loading.get(),
                move || {
                    if loading.get_untracked() {
                        return;
                    }
                    let Some((root, executable)) = tabs.with_untracked(|tabs| {
                        let tab = tabs.iter().find(|tab| tab.id == tab_id)?;
                        Some((tab.path.clone(), tab.git_executable.clone()))
                    }) else {
                        return;
                    };
                    let path = key.1.clone();
                    let key = key.clone();
                    loading.set(true);
                    crate::shared::file_preview::load(
                        move || WorktreeEdit::load(&root, &executable, &path),
                        move |result| {
                            let _ = loading.try_set(false);
                            match result {
                                Ok(source)
                                    if tabs.with_untracked(|tabs| {
                                        tabs.iter().any(|tab| tab.id == tab_id)
                                    }) =>
                                {
                                    edits.update(|drafts| {
                                        drafts.entry(key).or_insert_with(|| Draft {
                                            text: source.text.clone(),
                                            source: Arc::new(source),
                                            saving: false,
                                        });
                                    });
                                }
                                Ok(_) => {}
                                Err(error) => notice.set(Some(error)),
                            }
                        },
                    );
                },
            )
        },
    )
    .into_element();
    let session = cmd.session.clone();
    let panel =
        Box::new(move || {
            let Some(source) = edits
                .with_untracked(|drafts| drafts.get(&key).map(|draft| Arc::clone(&draft.source)))
            else {
                return view().into_element();
            };
            let get_key = key.clone();
            let input_key = key.clone();
            let save_key = key.clone();
            let cancel_key = key.clone();
            let busy_key = key.clone();
            let session = session.clone();
            let busy = computed(move || {
                edits.with(|drafts| drafts.get(&busy_key).is_some_and(|draft| draft.saving))
            });
            let save_controls = dynamic(move || {
                let cancel_key = cancel_key.clone();
                let save_key = save_key.clone();
                let session = session.clone();
                let disabled = busy.get();
                view()
                    .flex_row()
                    .gap(px(8.0))
                    .p(px(8.0))
                    .child(button(
                        move || i18n::t(language.get().as_str(), "common.cancel"),
                        ButtonVariant::Secondary,
                        ButtonSize::Small,
                        disabled,
                        move || {
                            edits.update(|drafts| {
                                drafts.remove(&cancel_key);
                            });
                        },
                    ))
                    .child(button(
                        move || i18n::t(language.get().as_str(), "form.save"),
                        ButtonVariant::Primary,
                        ButtonSize::Small,
                        disabled,
                        move || {
                            let Some((source, text)) = edits.with_untracked(|drafts| {
                                let draft = drafts.get(&save_key)?;
                                (!draft.saving)
                                    .then(|| (Arc::clone(&draft.source), draft.text.clone()))
                            }) else {
                                return;
                            };
                            edits.update(|drafts| {
                                drafts.get_mut(&save_key).unwrap().saving = true;
                            });
                            let save_key = save_key.clone();
                            let session = session.clone();
                            crate::shared::file_preview::load(
                                move || source.save(&text),
                                move |result| match result {
                                    Ok(()) => {
                                        edits.update(|drafts| {
                                            drafts.remove(&save_key);
                                        });
                                        session.refresh_after_repo_write(tab_id, false);
                                    }
                                    Err(error) => {
                                        edits.update(|drafts| {
                                            if let Some(draft) = drafts.get_mut(&save_key) {
                                                draft.saving = false;
                                            }
                                        });
                                        notice.set(Some(error.to_string()));
                                    }
                                },
                            );
                        },
                    ))
            });
            view()
                .flex_col()
                .flex_1()
                .min_h_0()
                .child(save_controls)
                .child(
                    view()
                        .flex_row()
                        .flex_1()
                        .min_h_0()
                        .child(
                            view()
                                .flex_1()
                                .min_w_0()
                                .child(crate::ui::text_input::code_view(
                                    path.clone(),
                                    source.base.clone(),
                                    "",
                                )),
                        )
                        .child(view().flex_1().min_w_0().child(
                            crate::ui::text_input::code_editor(
                                path.clone(),
                                move || {
                                    edits.with(|drafts| {
                                        drafts
                                            .get(&get_key)
                                            .map(|draft| draft.text.clone())
                                            .unwrap_or_default()
                                    })
                                },
                                "",
                                move || busy.get(),
                                move |value| {
                                    edits.update(|drafts| {
                                        if let Some(draft) = drafts.get_mut(&input_key) {
                                            draft.text = value.to_string();
                                        }
                                    })
                                },
                            ),
                        )),
                )
                .into_element()
        });
    FileEditor {
        active,
        button: button_view,
        panel,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_preserves_bom_and_crlf_and_refuses_external_changes() {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("gitui-save-edit-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let path = root.join("example.txt");
        let original = b"\xef\xbb\xbfprevious\r\n".to_vec();
        fs::write(&path, &original).unwrap();
        let edit = WorktreeEdit {
            root: root.clone(),
            path: path.clone(),
            original,
            base: String::new(),
            text: "previous\n".into(),
            crlf: true,
            bom: true,
        };
        edit.save("next\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfnext\r\n");
        assert!(edit.save("stale\n").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfnext\r\n");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        fs::remove_dir_all(root).unwrap();
    }
}
