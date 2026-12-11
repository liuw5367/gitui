//! 后台文件读取与历史预览文件的生存期。
use domain::{GitError, diff::PreviewSide};
use nsh_core::prelude::*;
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Clone)]
pub(crate) enum Content {
    Text(String),
    File(Arc<PreviewPath>),
}

pub(crate) struct PreviewPath {
    pub(crate) path: PathBuf,
    temporary: bool,
}

impl Drop for PreviewPath {
    fn drop(&mut self) {
        if self.temporary {
            let _ = fs::remove_file(&self.path);
            if let Some(directory) = self.path.parent() {
                let _ = fs::remove_dir(directory);
            }
        }
    }
}

const TEXT_LIMIT: u64 = 1024 * 1024;

pub(crate) fn read(repo: &git::Repo, side: &PreviewSide) -> Result<Content, GitError> {
    let io_error = |error: io::Error| GitError::Unreadable {
        path: side.path.clone(),
        reason: error.to_string(),
    };
    let name = Path::new(&side.path);
    if let Some(oid) = &side.oid {
        if !domain::diff::is_native_preview_container(name)
            && let git::SnapshotContent::Text(text) = repo.snapshot_content(oid)?
        {
            return Ok(Content::Text(text));
        }
        let (path, output) = temporary_file(name).map_err(io_error)?;
        repo.stream_snapshot_blob(oid, output)?;
        return Ok(Content::File(Arc::new(path)));
    }

    let original = repo.root().join(name);
    let metadata = fs::symlink_metadata(&original).map_err(&io_error)?;
    let path = original.canonicalize().map_err(&io_error)?;
    if !metadata.is_file() || !path.starts_with(repo.root()) {
        return Err(io_error(io::Error::from(io::ErrorKind::InvalidInput)));
    }
    if !domain::diff::is_native_preview_container(name) && metadata.len() <= TEXT_LIMIT {
        let mut bytes = Vec::new();
        fs::File::open(&path)
            .map_err(&io_error)?
            .take(TEXT_LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(io_error)?;
        if bytes.len() as u64 <= TEXT_LIMIT
            && let Some(text) = git::decode_snapshot_text(&bytes)
        {
            return Ok(Content::Text(text));
        }
    }
    Ok(Content::File(Arc::new(PreviewPath {
        path,
        temporary: false,
    })))
}

fn temporary_file(name: &Path) -> io::Result<(PreviewPath, fs::File)> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = name.file_name().ok_or(io::ErrorKind::InvalidInput)?;
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    loop {
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let directory =
            std::env::temp_dir().join(format!("gitui-preview-{}-{number}", std::process::id()));
        match builder.create(&directory) {
            Ok(()) => {
                let path = PreviewPath {
                    path: directory.join(name),
                    temporary: true,
                };
                let file = fs::File::create_new(&path.path)?;
                return Ok((path, file));
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
}

pub(crate) fn load<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
    complete: impl FnOnce(T) + 'static,
) {
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(work());
    });
    Owner::detached().run(|| {
        spawn(async move {
            loop {
                match receiver.try_recv() {
                    Ok(result) => return complete(result),
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => return,
                    Err(std::sync::mpsc::TryRecvError::Empty) => {
                        timer(std::time::Duration::from_millis(16)).await
                    }
                }
            }
        });
    });
}

pub(crate) fn diff_view(
    files: Arc<Vec<domain::diff::PreviewFile>>,
    (root, executable): (String, git::GitExecutable),
    language: Signal<SharedString>,
) -> AnyElement {
    use crate::{i18n, ui};
    use ui::{
        button::{self, ButtonSize, ButtonVariant},
        select::{self, SelectOption},
    };
    let selected = signal(0_usize);
    let before = signal(false);
    let retry = signal(0_u64);
    let options = files.clone();

    view()
        .w_full()
        .h_full()
        .min_h_0()
        .flex_col()
        .child(dynamic(move || {
            let index = selected.get();
            let file = &options[index];
            let both = file.before.is_some() && file.after.is_some();
            let mut controls = view()
                .w_full()
                .flex_row()
                .items_center()
                .flex_shrink_0()
                .gap(px(ui::GAP_SM))
                .p(px(ui::GAP_SM));
            if options.len() > 1 {
                controls = controls.child(
                    view().flex_1().min_w_0().child(select::select(
                        options
                            .iter()
                            .enumerate()
                            .map(|(i, file)| {
                                let name = file.path().to_owned();
                                SelectOption::new(i.to_string(), move || name.clone())
                            })
                            .collect(),
                        index.to_string(),
                        None,
                        false,
                        move |id| {
                            if let Ok(index) = id.parse() {
                                before.set(false);
                                selected.set(index);
                            }
                        },
                    )),
                );
            }
            if both {
                let showing_before = before.get();
                controls = controls.child(button::button(
                    move || {
                        i18n::t(
                            language.get().as_str(),
                            if showing_before {
                                "diff.previewAfter"
                            } else {
                                "diff.previewBefore"
                            },
                        )
                    },
                    ButtonVariant::Secondary,
                    ButtonSize::Small,
                    false,
                    move || before.set(!showing_before),
                ));
            }
            if options.len() > 1 || both {
                controls.into_element()
            } else {
                view().into_element()
            }
        }))
        .child(
            view()
                .w_full()
                .flex_1()
                .min_h_0()
                .overflow_hidden()
                .child(dynamic(move || {
                    let file = &files[selected.get()];
                    retry.get();
                    let side = if before.get() {
                        file.before.as_ref()
                    } else {
                        file.after.as_ref()
                    }
                    .or(file.before.as_ref())
                    .or(file.after.as_ref())
                    .expect("preview file has at least one side")
                    .clone();
                    let name = side.path.clone();
                    let root = root.clone();
                    let executable = executable.clone();
                    let result = signal_with(None, SignalEquals::Never);
                    let read_request = git::ReadCancellation::default();
                    let cancellation = read_request.clone();
                    cleanup(move || cancellation.cancel());
                    load(
                        move || {
                            read_request.run(|| {
                                read(&git::Repo::open_with_executable(&root, &executable)?, &side)
                            })
                        },
                        move |value| {
                            result.try_set(Some(value));
                        },
                    );
                    dynamic(move || match result.get() {
                        None => ui::file_preview::status(language, "files.previewLoading"),
                        Some(Ok(content)) => {
                            ui::file_preview::content(name.clone(), content, language)
                        }
                        Some(Err(_)) => view()
                            .w_full()
                            .h_full()
                            .flex_col()
                            .items_center()
                            .justify_center()
                            .child(ui::file_preview::status(
                                language,
                                "files.snapshotPreviewFailed",
                            ))
                            .child(button::button(
                                move || i18n::t(language.get().as_str(), "files.retry"),
                                ButtonVariant::Secondary,
                                ButtonSize::Small,
                                false,
                                move || retry.update(|attempt| *attempt += 1),
                            ))
                            .into_element(),
                    })
                })),
        )
        .into_element()
}
