use crate::ui::button::{ButtonSize, ButtonVariant, button, icon_button_tip};
use crate::{design, i18n, ui};
use chrono::{DateTime, Local};
use nsh_core::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

const OUTPUT_LIMIT: usize = 256 * 1024;
const PAGE_SIZE: usize = 30;
const COLLAPSED_LINES: usize = 6;
const COLLAPSED_CHARS: usize = 240;

// 日志在文件中追加，文件路径与记录的结束字节位置可区分内容相同的记录。
type EntryId = (PathBuf, u64);

#[derive(Clone, Deserialize, PartialEq, Serialize)]
struct Entry {
    #[serde(skip)]
    id: EntryId,
    repository: Option<PathBuf>,
    started: i64,
    elapsed_ms: u64,
    command: String,
    code: Option<i32>,
    cancelled: bool,
    stdout: String,
    stderr: String,
    truncated: bool,
}

pub(super) fn install() {
    git::observe_commands(|record, stdout, stderr, truncated| {
        let args = record.args.iter().map(|arg| arg.to_str().unwrap_or(""));
        let args = if record.args.first().is_some_and(|arg| arg == "-C") {
            args.skip(2)
        } else {
            args.skip(0)
        };
        if is_user_command(args)
            && let Err(error) = append(&directory(), record, stdout, stderr, truncated)
        {
            log::warn!("Unable to write Git operation log: {error}");
        }
    });
}

fn is_user_command<'a>(mut args: impl Iterator<Item = &'a str>) -> bool {
    match args.next() {
        Some(
            "fetch" | "pull" | "push" | "merge" | "cherry-pick" | "commit" | "reset" | "rebase"
            | "revert" | "checkout" | "switch" | "add" | "restore" | "apply" | "rm" | "clean"
            | "update-ref" | "init" | "clone",
        ) => true,
        Some("stash") => matches!(
            args.next(),
            Some("push" | "pop" | "apply" | "drop" | "clear")
        ),
        Some("remote") => matches!(args.next(), Some("add" | "remove" | "rename" | "set-url")),
        Some("worktree") => matches!(args.next(), Some("add" | "remove" | "prune")),
        Some("submodule") => matches!(args.next(), Some("update" | "sync" | "deinit" | "add")),
        Some("branch" | "tag") => args.next().is_some_and(|arg| {
            !matches!(
                arg,
                "--list" | "-l" | "-a" | "--all" | "-r" | "--remotes" | "--show-current"
            )
        }),
        Some("config") => match args.next() {
            Some("--unset") => true,
            Some(key) if !key.starts_with('-') => args.next().is_some(),
            _ => false,
        },
        _ => false,
    }
}

fn is_logged_operation(command: &str) -> bool {
    // Persisted commands use shell quoting. Skip the executable and its optional -C path.
    static PREFIX: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"^(?:'[^']*'|\\.|[^\s'\\])+ (?:-C (?:'[^']*'|\\.|[^\s'\\])+ )?").unwrap()
    });
    PREFIX
        .find(command)
        .is_some_and(|prefix| is_user_command(command[prefix.end()..].split_whitespace()))
}

fn directory() -> PathBuf {
    if let Some(home) = std::env::var_os("APP_HOME") {
        return PathBuf::from(home).join("logs");
    }
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Library/Caches")
        .join(crate::brand::STORAGE_DIR)
        .join("logs")
}

fn repository_directory(logs: &Path, repository: Option<&Path>) -> PathBuf {
    let Some(repository) = repository else {
        return logs.join("_global");
    };
    let name = repository.file_name().unwrap_or_default().to_string_lossy();
    let name: String = name.chars().take(48).collect();
    // FNV-1a over the canonical path gives same-named repositories distinct
    // directories and keeps the directory name stable across app versions.
    let hash = repository
        .as_os_str()
        .as_encoded_bytes()
        .iter()
        .fold(0xcbf29ce484222325_u64, |hash, byte| {
            (hash ^ u64::from(*byte)).wrapping_mul(0x100000001b3)
        });
    logs.join(format!("{name}-{hash:016x}"))
}

fn redact(text: &str) -> String {
    static USER_INFO: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"(?i)([a-z][a-z0-9+.-]*://)[^\s/@]+@").unwrap());
    static SECRET: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?im)((?:proxy-)?authorization\s*:\s*)[^\r\n]+|((?:token|access[_-]?token|oauth[_-]?token|password|passwd|client[_-]?secret|private[_-]?token|api[_-]?key)\s*[=:]\s*)[^\s&#]+").unwrap()
    });
    static TOKEN: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-)[a-zA-Z0-9_-]+").unwrap()
    });
    let text = USER_INFO.replace_all(text, "${1}[redacted]@");
    let text = SECRET.replace_all(&text, "${1}${2}[redacted]");
    TOKEN.replace_all(&text, "[redacted]").into_owned()
}

fn quote(argument: &str) -> String {
    if !argument.is_empty()
        && argument
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_./:=+@".contains(&byte))
    {
        return argument.to_owned();
    }
    format!("'{}'", argument.replace('\'', "'\\''"))
}

fn append(
    directory: &Path,
    record: git::CommandRecord,
    stdout: &[u8],
    stderr: &[u8],
    already_truncated: bool,
) -> io::Result<()> {
    let date = DateTime::<Local>::from(record.started);
    let command = std::iter::once(record.program)
        .chain(record.args)
        .map(|arg| quote(&redact(&arg.to_string_lossy())))
        .collect::<Vec<_>>()
        .join(" ");
    let mut truncated = already_truncated;
    let mut remaining = OUTPUT_LIMIT;
    let mut output = |bytes: &[u8]| {
        // Redact complete lines before truncating so the limit cannot expose a partial credential.
        let mut result = String::new();
        for line in bytes.split_inclusive(|byte| *byte == b'\n' || *byte == b'\r') {
            let clean = redact(&String::from_utf8_lossy(line)).replace('\r', "\n");
            let length = clean.floor_char_boundary(remaining.min(clean.len()));
            result.push_str(&clean[..length]);
            remaining -= length;
            if length < clean.len() {
                truncated = true;
                break;
            }
        }
        result
    };
    let stderr = output(stderr);
    let stdout = output(stdout);
    let entry = Entry {
        id: EntryId::default(),
        repository: record
            .directory
            .map(|path| path.canonicalize().unwrap_or(path)),
        started: date.timestamp(),
        elapsed_ms: record.elapsed.as_millis() as u64,
        command,
        code: record.code,
        cancelled: record.cancelled,
        stdout,
        stderr,
        truncated,
    };
    let directory = repository_directory(directory, entry.repository.as_deref());
    fs::create_dir_all(&directory)?;
    let mut options = OpenOptions::new();
    options.create(true).read(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(directory.join(format!("{}.jsonl", date.format("%Y%m%d"))))?;
    let mut line = serde_json::to_vec(&entry)?;
    line.push(b'\n');
    file.lock()?;
    if file.metadata()?.len() > 0 {
        let mut tail = [0];
        file.seek(SeekFrom::End(-1))?;
        file.read_exact(&mut tail)?;
        if tail[0] != b'\n' {
            file.write_all(b"\n")?;
        }
    }
    file.write_all(&line)
}

fn log_days(directory: &Path, legacy: &Path) -> Vec<String> {
    let today = Local::now().format("%Y%m%d").to_string();
    let mut days = vec![today];
    let files = [directory, legacy]
        .into_iter()
        .filter_map(|path| fs::read_dir(path).ok())
        .flatten()
        .flatten();
    for entry in files {
        let name = entry.file_name();
        if let Some(day) = name.to_str().and_then(|name| name.strip_suffix(".jsonl"))
            && chrono::NaiveDate::parse_from_str(day, "%Y%m%d").is_ok()
        {
            days.push(day.to_owned());
        }
    }
    days.sort_unstable_by(|left, right| right.cmp(left));
    days.dedup();
    days
}

fn read_day(
    path: &Path,
    repository: Option<&Path>,
    limit: usize,
    query: &str,
) -> io::Result<Vec<Entry>> {
    let search = (!query.is_empty())
        .then(|| {
            regex::RegexBuilder::new(&regex::escape(query))
                .case_insensitive(true)
                .build()
        })
        .transpose()
        .map_err(io::Error::other)?;
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut entries = Vec::new();
    let mut file = file;
    let mut position = file.metadata()?.len();
    let mut remainder = Vec::new();
    let mut buffer = vec![0; OUTPUT_LIMIT];
    while position > 0 {
        let size = position.min(buffer.len() as u64) as usize;
        position -= size as u64;
        file.seek(SeekFrom::Start(position))?;
        file.read_exact(&mut buffer[..size])?;

        let block = &buffer[..size];
        let first_break = block.iter().position(|byte| *byte == b'\n');
        let start = match first_break {
            Some(index) if position > 0 => index + 1,
            None if position > 0 => {
                let mut prefix = block.to_vec();
                prefix.append(&mut remainder);
                remainder = prefix;
                continue;
            }
            _ => 0,
        };
        let mut line_end = position + size as u64 + remainder.len() as u64;
        let mut lines = block[start..].rsplit(|byte| *byte == b'\n');
        let mut last = lines.next().unwrap_or_default().to_vec();
        last.append(&mut remainder);
        for line in std::iter::once(last.as_slice()).chain(lines) {
            let end = line_end;
            line_end = line_end.saturating_sub(line.len() as u64 + 1);
            if let Ok(mut entry) = serde_json::from_slice::<Entry>(line)
                && (repository.is_none() || entry.repository.as_deref() == repository)
                && is_logged_operation(&entry.command)
                && search.as_ref().is_none_or(|search| {
                    [&entry.command, &entry.stdout, &entry.stderr]
                        .into_iter()
                        .any(|text| search.is_match(text))
                })
            {
                entry.id = (path.to_owned(), end);
                entries.push(entry);
                if entries.len() == limit {
                    return Ok(entries);
                }
            }
        }
        if start > 0 {
            remainder.extend_from_slice(&block[..start - 1]);
        }
    }
    Ok(entries)
}

fn read_repository_day(
    file: &Path,
    legacy: &Path,
    repository: Option<&Path>,
    limit: usize,
    query: &str,
) -> io::Result<Vec<Entry>> {
    let mut entries = read_day(file, repository, limit, query)?;
    if entries.len() < limit {
        entries.extend(read_day(legacy, repository, limit - entries.len(), query)?);
    }
    Ok(entries)
}

/// Operation log presentation data for the NSH TSX page.
pub(crate) fn tsx_snapshot(
    language: &str,
    visible: bool,
    repository: Option<&str>,
    selected_day: &str,
    limit: usize,
    query: &str,
) -> String {
    let labels = [
        ("title", "gitLog.title"),
        ("search", "gitLog.search"),
        ("older", "gitLog.older"),
        ("newer", "gitLog.newer"),
        ("empty", "gitLog.empty"),
        ("noMatches", "gitLog.noMatches"),
        ("readFailed", "gitLog.readFailed"),
        ("more", "gitLog.more"),
        ("expand", "gitLog.expand"),
        ("collapse", "gitLog.collapse"),
        ("truncated", "gitLog.truncated"),
        ("cancelled", "gitLog.cancelled"),
        ("noExit", "gitLog.noExit"),
    ]
    .into_iter()
    .map(|(name, key)| (name, crate::i18n::t(language, key)))
    .collect::<std::collections::HashMap<_, _>>();

    let repository = repository
        .map(PathBuf::from)
        .map(|path| path.canonicalize().unwrap_or(path));
    let repository_path = repository
        .as_ref()
        .map(|path| path.to_string_lossy().into_owned());
    if !visible {
        return serde_json::json!({
            "visible": false,
            "repository": repository_path,
            "days": [],
            "day": "",
            "rows": [],
            "error": false,
            "labels": labels,
        })
        .to_string();
    }

    let directory = directory();
    let project_directory = repository_directory(&directory, repository.as_deref());
    let days = log_days(&project_directory, &directory);
    let day = if days.iter().any(|candidate| candidate == selected_day) {
        selected_day.to_owned()
    } else {
        days.first().cloned().unwrap_or_default()
    };
    let (rows, error) = if day.is_empty() {
        (Vec::new(), false)
    } else {
        let filename = format!("{day}.jsonl");
        match read_repository_day(
            &project_directory.join(&filename),
            &directory.join(&filename),
            repository.as_deref(),
            limit.clamp(1, PAGE_SIZE * 100).saturating_add(1),
            query.trim(),
        ) {
            Ok(entries) => {
                let rows = entries
                    .into_iter()
                    .map(|entry| {
                        let time = DateTime::from_timestamp(entry.started, 0)
                            .map(|date| {
                                date.with_timezone(&Local)
                                    .format("%Y-%m-%d %H:%M:%S")
                                    .to_string()
                            })
                            .unwrap_or_default();
                        let result = if entry.cancelled {
                            labels["cancelled"].clone()
                        } else if let Some(code) = entry.code {
                            crate::i18n::with_arguments(
                                language,
                                "gitLog.exit",
                                &[("code", code.to_string())],
                            )
                        } else {
                            labels["noExit"].clone()
                        };
                        serde_json::json!({
                            "id": format!("{}:{}", entry.id.0.display(), entry.id.1),
                            "started": entry.started,
                            "time": time,
                            "metadata": format!("{time} · {result} · {} ms", entry.elapsed_ms),
                            "elapsedMs": entry.elapsed_ms,
                            "command": entry.command,
                            "code": entry.code,
                            "cancelled": entry.cancelled,
                            "stdout": entry.stdout.replace('\0', "\\0"),
                            "stderr": entry.stderr.replace('\0', "\\0"),
                            "truncated": entry.truncated,
                        })
                    })
                    .collect::<Vec<_>>();
                (rows, false)
            }
            Err(_) => (Vec::new(), true),
        }
    };

    return serde_json::json!({
        "visible": true,
        "repository": repository_path,
        "days": days,
        "day": day,
        "rows": rows,
        "error": error,
        "labels": labels,
    })
    .to_string();
}

pub(super) fn panel(
    language: Signal<SharedString>,
    repository: Option<String>,
) -> impl IntoElement {
    panel_at(language, repository, directory())
}

fn panel_at(
    language: Signal<SharedString>,
    repository: Option<String>,
    directory: PathBuf,
) -> impl IntoElement {
    let repository = repository
        .map(PathBuf::from)
        .map(|path| path.canonicalize().unwrap_or(path));
    let project_directory = repository_directory(&directory, repository.as_deref());
    let days = signal(log_days(&project_directory, &directory));
    let selected = signal(None::<String>);
    let query = signal(String::new());
    let limit = signal(PAGE_SIZE);
    let list_scroll = element_ref();
    let at_top = signal(true);
    let entries = signal(Option::<Result<Vec<Entry>, ()>>::None);
    let expanded_entries = signal(HashSet::<EntryId>::new());
    let active_day = move || selected.get().unwrap_or_else(|| days.get()[0].clone());
    spawn(async move {
        let mut previous: Option<(String, [Option<u64>; 2], usize, String)> = None;
        loop {
            let available = log_days(&project_directory, &directory);
            if days.get_untracked() != available {
                days.set(available);
            }
            let day = selected
                .get_untracked()
                .unwrap_or_else(|| days.get_untracked()[0].clone());
            let filename = format!("{day}.jsonl");
            let path = project_directory.join(&filename);
            let legacy = directory.join(&filename);
            let lengths =
                [&path, &legacy].map(|path| fs::metadata(path).ok().map(|metadata| metadata.len()));
            let count = limit.get_untracked();
            let search = query.get_untracked().trim().to_owned();
            let identity = (day, lengths, count, search.clone());
            let selection_changed = previous.as_ref().is_none_or(|(day, _, count, query)| {
                day != &identity.0 || *count != identity.2 || query != &identity.3
            });
            if (previous.as_ref() != Some(&identity) || entries.with_untracked(Option::is_none))
                && (selection_changed || at_top.get_untracked())
            {
                let repo = repository.clone();
                let (send, receive) = std::sync::mpsc::channel();
                std::thread::spawn(move || {
                    let _ = send.send(
                        read_repository_day(&path, &legacy, repo.as_deref(), count + 1, &search)
                            .map_err(|_| ()),
                    );
                });
                let result = loop {
                    match receive.try_recv() {
                        Ok(result) => break result,
                        Err(std::sync::mpsc::TryRecvError::Disconnected) => break Err(()),
                        Err(std::sync::mpsc::TryRecvError::Empty) => {
                            timer(std::time::Duration::from_millis(30)).await
                        }
                    }
                };
                if selected
                    .get_untracked()
                    .as_ref()
                    .unwrap_or(&days.get_untracked()[0])
                    == &identity.0
                    && limit.get_untracked() == count
                    && query.get_untracked().trim() == identity.3
                    && (selection_changed || at_top.get_untracked())
                {
                    if entries.get_untracked().as_ref() != Some(&result) {
                        entries.set(Some(result));
                    }
                    previous = Some(identity);
                }
            }
            timer(std::time::Duration::from_millis(500)).await;
        }
    });
    let date_button = move |step: isize, icon, label| {
        let destination = move || {
            let day = active_day();
            let available = days.get();
            let index = available.iter().position(|candidate| candidate == &day)?;
            available.get(index.checked_add_signed(step)?).cloned()
        };
        dynamic(move || {
            icon_button_tip(
                icon,
                move || i18n::t(language.get().as_str(), label),
                ButtonSize::Small,
                destination().is_none(),
                move || i18n::t(language.get().as_str(), label),
                move || {
                    if let Some(day) = destination() {
                        selected.set(Some(day));
                        entries.set(None);
                        limit.set(PAGE_SIZE);
                        list_scroll.scroll_to_offset(px(0.0), false);
                        at_top.set(true);
                    }
                },
            )
            .into_element()
        })
    };
    view()
        .w_full()
        .h_full()
        .flex_col()
        .min_h_0()
        .min_w_0()
        .bg(design::content)
        .child(
            view()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .p(px(ui::GAP))
                .border_b_1()
                .border_color(design::line_soft)
                .child(
                    text(move || i18n::t(language.get().as_str(), "gitLog.title"))
                        .text_size(px(ui::TITLE))
                        .font_weight(FontWeight::MEDIUM),
                )
                .child(view().flex_1())
                .child(
                    view()
                        .w(px(232.0))
                        .min_w_0()
                        .child(ui::text_input::search_field(
                            query,
                            move || i18n::t(language.get().as_str(), "gitLog.search"),
                            None,
                            move |value| {
                                if query.get_untracked().trim() != value.trim() {
                                    entries.set(None);
                                    limit.set(PAGE_SIZE);
                                    list_scroll.scroll_to_offset(px(0.0), false);
                                    at_top.set(true);
                                }
                                query.set(value.to_owned());
                            },
                        )),
                )
                .child(date_button(1, "chev-left", "gitLog.older"))
                .child(text(active_day).text_size(px(ui::SECONDARY)))
                .child(date_button(-1, "chev-right", "gitLog.newer")),
        )
        .child(
            scroll()
                .element_ref(&list_scroll)
                .w_full()
                .flex_1()
                .min_h_0()
                .on_scroll(move |event: &ScrollEvent| {
                    let top = event.offset.y <= Points::ZERO;
                    if at_top.get_untracked() != top {
                        at_top.set(top);
                    }
                })
                .child(dynamic(move || {
                    let Some(result) = entries.get() else {
                        return view().into_element();
                    };
                    let records = match result {
                        Ok(records) if !records.is_empty() => records,
                        result => {
                            let key = if result.is_err() {
                                "gitLog.readFailed"
                            } else {
                                if query.get().trim().is_empty() {
                                    "gitLog.empty"
                                } else {
                                    "gitLog.noMatches"
                                }
                            };
                            return view()
                                .p(px(ui::GAP))
                                .child(
                                    text(move || i18n::t(language.get().as_str(), key))
                                        .text_size(px(ui::SECONDARY))
                                        .text_color(design::text3),
                                )
                                .into_element();
                        }
                    };
                    let count = limit.get();
                    let more = records.len() > count;
                    let mut list = view().w_full().flex_col();
                    for entry in records.into_iter().take(count) {
                        list = list.child(row(language, entry, expanded_entries));
                    }
                    list.when(more, |list| {
                        list.child(button(
                            move || i18n::t(language.get().as_str(), "gitLog.more"),
                            ButtonVariant::Ghost,
                            ButtonSize::Small,
                            false,
                            move || limit.set(limit.get_untracked() + PAGE_SIZE),
                        ))
                    })
                    .into_element()
                })),
        )
}

fn row(
    language: Signal<SharedString>,
    entry: Entry,
    expanded_entries: Signal<HashSet<EntryId>>,
) -> impl IntoElement {
    let fields = [&entry.command, &entry.stdout, &entry.stderr];
    let foldable = fields
        .iter()
        .flat_map(|field| field.lines())
        .take(COLLAPSED_LINES + 1)
        .count()
        > COLLAPSED_LINES
        || fields
            .iter()
            .flat_map(|field| field.chars())
            .take(COLLAPSED_CHARS + 1)
            .count()
            > COLLAPSED_CHARS;
    // 每行只订阅自己的状态，列表重建时从页面级状态恢复。
    let expanded =
        signal(foldable && expanded_entries.with_untracked(|ids| ids.contains(&entry.id)));
    let id = entry.id.clone();
    let time = DateTime::from_timestamp(entry.started, 0)
        .map(|date| {
            date.with_timezone(&Local)
                .format("%Y-%m-%d %H:%M:%S")
                .to_string()
        })
        .unwrap_or_default();
    let metadata = move || {
        let language = language.get();
        let result = if entry.cancelled {
            i18n::t(language.as_str(), "gitLog.cancelled")
        } else if let Some(code) = entry.code {
            i18n::with_arguments(
                language.as_str(),
                "gitLog.exit",
                &[("code", code.to_string())],
            )
        } else {
            i18n::t(language.as_str(), "gitLog.noExit")
        };
        format!("{time} · {result} · {} ms", entry.elapsed_ms)
    };
    view()
        .w_full()
        .flex_col()
        .gap(px(ui::GAP))
        .p(px(ui::GAP))
        .border_b_1()
        .border_color(design::line_soft)
        .selectable(true)
        .child(
            view()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .child(
                    text(metadata)
                        .text_size(px(ui::SECONDARY))
                        .text_color(design::text),
                )
                .when(foldable, |header| {
                    header.child(view().flex_1()).child(button(
                        move || {
                            i18n::t(
                                language.get().as_str(),
                                if expanded.get() {
                                    "gitLog.collapse"
                                } else {
                                    "gitLog.expand"
                                },
                            )
                        },
                        ButtonVariant::Ghost,
                        ButtonSize::Small,
                        false,
                        move || {
                            let open = !expanded.get_untracked();
                            expanded_entries.update(|ids| {
                                if open {
                                    ids.insert(id.clone());
                                } else {
                                    ids.remove(&id);
                                }
                            });
                            expanded.set(open);
                        },
                    ))
                }),
        )
        .child(dynamic(move || {
            if !foldable || expanded.get() {
                return details(language, &entry).into_element();
            }
            let first_line = entry.command.lines().next().unwrap_or_default();
            let mut preview: String = first_line.chars().take(COLLAPSED_CHARS).collect();
            if preview.len() < entry.command.len() {
                preview.push('…');
            }
            command_line(&preview).into_element()
        }))
}

fn details(language: Signal<SharedString>, entry: &Entry) -> impl IntoElement {
    let mut row = view()
        .w_full()
        .flex_col()
        .gap(px(ui::GAP))
        .child(command_line(&entry.command));
    if !entry.stdout.is_empty() {
        row = row.child(code(format!("\n{}", entry.stdout.replace('\0', "\\0"))));
    }
    if !entry.stderr.is_empty() {
        row = row
            .child(
                text("stderr")
                    .text_size(px(ui::META))
                    .text_color(design::text),
            )
            .child(code(entry.stderr.replace('\0', "\\0")));
    }
    row.when(entry.truncated, |row| {
        row.child(
            text(move || i18n::t(language.get().as_str(), "gitLog.truncated"))
                .text_size(px(ui::SECONDARY))
                .text_color(design::text),
        )
    })
}

fn command_line(command: &str) -> impl IntoElement {
    // Match the shell quoting used when storing arguments, including embedded spaces.
    static ARGUMENT: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"(?:'[^']*'|\\.|[^\s'\\])+").unwrap());
    let mut line = text("")
        .font_family(ui::MONO)
        .text_size(px(ui::CODE))
        .line_height(px(ui::CODE_LINE))
        .text_color(design::text);
    let mut end = 0;
    let mut subcommand = 1;
    let mut positional_only = false;
    for (index, argument) in ARGUMENT.find_iter(command).enumerate() {
        let value = argument.as_str();
        if index == 1 && value == "-C" {
            subcommand = 3;
        }
        let color = if index == 0 || index == subcommand {
            design::accent2()
        } else if !positional_only && value.starts_with('-') {
            design::token("purple")
        } else {
            design::ok()
        };
        positional_only |= value == "--";
        if end < argument.start() {
            line = line.child(text(command[end..argument.start()].to_owned()));
        }
        line = line.child(text(value.to_owned()).text_color(color));
        end = argument.end();
    }
    line.child(text(command[end..].to_owned()))
}

fn code(content: String) -> impl IntoElement {
    text(content)
        .text_size(px(ui::CODE))
        .line_height(px(ui::CODE_LINE))
        .font_family(ui::MONO)
        .text_color(design::text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use std::time::{Duration, SystemTime};

    fn record(repository: PathBuf, started: SystemTime, code: i32) -> git::CommandRecord {
        git::CommandRecord {
            directory: Some(repository),
            program: "git".into(),
            args: ["fetch", "https://user:password@example.com/project"]
                .into_iter()
                .map(Into::into)
                .collect(),
            started,
            elapsed: Duration::from_millis(20),
            code: Some(code),
            cancelled: false,
        }
    }

    #[test]
    fn daily_logs_preserve_command_results_and_filter_concurrent_records() {
        let directory = std::env::temp_dir().join(format!(
            "gitui-operation-log-{}-{}",
            std::process::id(),
            store::now_unix()
        ));
        let repo = directory.join("repo");
        let day = |day| {
            Local
                .with_ymd_and_hms(2026, 11, day, 23, 59, 59)
                .single()
                .unwrap()
                .into()
        };
        let large = "\\patch\n".repeat(40_000);
        append(
            &directory,
            record(repo.clone(), day(29), 0),
            large.as_bytes(),
            b"",
            false,
        )
        .unwrap();
        std::thread::scope(|scope| {
            for code in [0, 1, 128] {
                let directory = &directory;
                let repo = repo.clone();
                scope.spawn(move || {
                    append(
                        directory,
                        record(repo, day(30), code),
                        b"Fetched\n",
                        b"Authorization: Bearer secret\n",
                        false,
                    )
                    .unwrap();
                });
            }
        });
        append(
            &directory,
            record(directory.join("other"), day(30), 0),
            b"",
            b"",
            false,
        )
        .unwrap();

        let project = repository_directory(&directory, Some(&repo));
        let first = read_day(&project.join("20261129.jsonl"), Some(&repo), 1, "").unwrap();
        let second = read_day(&project.join("20261130.jsonl"), Some(&repo), 10, "").unwrap();
        assert_eq!(
            read_day(&project.join("20261130.jsonl"), Some(&repo), 10, "FETCHED")
                .unwrap()
                .len(),
            3
        );
        assert!(
            read_day(&project.join("20261130.jsonl"), Some(&repo), 10, "missing")
                .unwrap()
                .is_empty()
        );
        let other = repository_directory(&directory, Some(&directory.join("other")));
        assert!(other.join("20261130.jsonl").exists());
        assert_ne!(
            project,
            repository_directory(&directory, Some(&directory.join("same-name/repo")))
        );

        let legacy = directory.join("20261130.jsonl");
        fs::copy(project.join("20261130.jsonl"), &legacy).unwrap();
        let both =
            read_repository_day(&project.join("20261130.jsonl"), &legacy, Some(&repo), 4, "")
                .unwrap();
        assert_eq!(both.len(), 4);
        fs::remove_dir_all(&directory).unwrap();
        assert!(first[0].truncated);
        assert_eq!(first[0].stdout.len(), OUTPUT_LIMIT);
        assert_eq!(second.len(), 3);
        for entry in &second {
            assert!(entry.command.contains("git fetch"));
            assert!(entry.command.contains("[redacted]@example.com"));
            assert!(!entry.command.contains("password"));
            assert_eq!(entry.stdout, "Fetched\n");
            assert_eq!(entry.stderr, "Authorization: [redacted]\n");
        }
        let mut codes = second
            .iter()
            .map(|entry| entry.code.unwrap())
            .collect::<Vec<_>>();
        codes.sort_unstable();
        assert_eq!(codes, [0, 1, 128]);
    }

    #[test]
    fn operation_filter_keeps_actions_and_excludes_background_reads() {
        for command in [
            "git fetch origin",
            "git pull",
            "git push",
            "git merge branch",
            "git cherry-pick abc",
            "git commit --amend",
            "git reset --hard abc",
            "git rebase -i abc",
            "git -C '/tmp/repo with spaces' stash push",
            "git branch topic",
            "'/path with spaces/git' -C '/tmp/repo' worktree add target branch",
        ] {
            assert!(is_logged_operation(command), "{command}");
        }
        for command in [
            "git status",
            "git diff",
            "git log",
            "git rev-parse HEAD",
            "git remote get-url origin",
            "git stash show abc",
            "git worktree list",
            "git config --get user.name",
            "git submodule status",
            "git branch --list",
        ] {
            assert!(!is_logged_operation(command), "{command}");
        }
    }

    static PANEL_DIRECTORY: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

    #[component]
    fn LogFixture() -> impl IntoElement {
        let directory = PANEL_DIRECTORY.get().unwrap().clone();
        view().w_full().h_full().child(dynamic(move || {
            panel_at(signal("en".into()), None, directory.clone()).into_element()
        }))
    }

    #[test]
    fn panel_toggles_long_output_and_searches_hidden_text() {
        let directory =
            std::env::temp_dir().join(format!("gitui-log-panel-{}", std::process::id()));
        PANEL_DIRECTORY.set(directory.clone()).unwrap();
        let mut invocation = record(directory.clone(), SystemTime::now(), 128);
        invocation.directory = None;
        let started = DateTime::<Local>::from(invocation.started);
        append(
            &directory,
            invocation,
            b"fetch output",
            b"fetch error",
            false,
        )
        .unwrap();
        let mut invocation = record(directory.clone(), SystemTime::now(), 0);
        invocation.directory = None;
        append(
            &directory,
            invocation,
            b"long output\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\n",
            b"hidden search target",
            false,
        )
        .unwrap();
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(
            nsh_core::element::Root::of::<LogFixture>(),
        ))
        .unwrap();
        app.first_render().unwrap();
        for selector in ["Operation Log", "fetch output", "fetch error"] {
            app.wait_for(selector).unwrap();
        }
        let nodes = app.screen().layout_nodes();
        let position = |content: &str| {
            nodes
                .iter()
                .find(|node| {
                    node.text
                        .as_ref()
                        .is_some_and(|text| text.text.text.contains(content))
                })
                .unwrap()
                .bounds
                .origin
                .y
                .0
        };
        assert!(position(&started.format("%Y-%m-%d %H:%M:%S").to_string()) < position("git fetch"));
        assert!(!nodes.iter().any(|node| {
            node.text
                .as_ref()
                .is_some_and(|text| text.text.text == "stdout")
        }));
        let timeout = Duration::from_secs(2);
        app.wait_for("Expand").unwrap();
        app.wait_for_gone("hidden search target", timeout).unwrap();
        app.press("Expand").unwrap();
        app.wait_for("hidden search target").unwrap();
        app.type_text("Search commands and output", "line 7")
            .unwrap();
        app.wait_for_gone("fetch error", timeout).unwrap();
        app.wait_for("hidden search target").unwrap();
        app.press("Collapse").unwrap();
        app.wait_for_gone("hidden search target", timeout).unwrap();
        app.wait_for("Expand").unwrap();
        app.type_text("Search commands and output", "no such output")
            .unwrap();
        app.wait_for("No matching operations on this day.").unwrap();
        drop(app);
        fs::remove_dir_all(directory).unwrap();
    }
}
