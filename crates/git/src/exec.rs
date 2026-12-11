//! 本模块负责起 Git 进程：命令拼装、stdout/stderr 收集、输出截断与展示上限。

use domain::GitError;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// 一次界面只读请求的取消信号。在实际执行命令的阻塞线程中启用。
#[derive(Clone, Default)]
pub struct ReadCancellation(Arc<AtomicBool>);

impl PartialEq for ReadCancellation {
    fn eq(&self, other: &Self) -> bool {
        self.same_request(other)
    }
}

impl Eq for ReadCancellation {}

pub(crate) fn read_is_cancelled() -> bool {
    READ_CANCELLATION.with(|slot| {
        slot.borrow()
            .as_ref()
            .is_some_and(ReadCancellation::is_cancelled)
    })
}

thread_local! {
    static READ_CANCELLATION: std::cell::RefCell<Option<ReadCancellation>> = const {
        std::cell::RefCell::new(None)
    };
}

impl ReadCancellation {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }

    pub fn same_request(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }

    pub fn run<T>(&self, read: impl FnOnce() -> T) -> T {
        struct Restore(Option<ReadCancellation>);
        impl Drop for Restore {
            fn drop(&mut self) {
                READ_CANCELLATION.with(|slot| slot.replace(self.0.take()));
            }
        }
        let _restore = Restore(READ_CANCELLATION.with(|slot| slot.replace(Some(self.clone()))));
        read()
    }
}

/// Git 可执行文件。应用显式选择路径；库测试与兼容入口默认使用 PATH 中的 `git`。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GitExecutable {
    path: PathBuf,
    env: Vec<(OsString, OsString)>,
}

impl GitExecutable {
    /// 使用进程启动环境 PATH 中的 `git`。
    pub fn system() -> Self {
        return Self {
            path: PathBuf::from("git"),
            env: Vec::new(),
        };
    }

    /// 使用设置页选择的可执行文件路径。
    pub fn from_path(path: impl Into<PathBuf>) -> Self {
        return Self {
            path: path.into(),
            env: Vec::new(),
        };
    }

    /// 当前配置的程序路径。
    pub fn path(&self) -> &Path {
        return &self.path;
    }

    /// 为此操作启动的 Git 进程及其子进程附加环境变量。
    pub fn with_env(mut self, key: impl AsRef<OsStr>, value: impl AsRef<OsStr>) -> Self {
        let key = key.as_ref().to_os_string();
        if let Some((_, current)) = self.env.iter_mut().find(|(name, _)| name == &key) {
            *current = value.as_ref().to_os_string();
        } else {
            self.env.push((key, value.as_ref().to_os_string()));
        }
        return self;
    }

    /// 为此 Git 进程追加一条高优先级配置。
    pub fn with_config(self, key: &str, value: &str) -> Self {
        let configured_count = self
            .env
            .iter()
            .find(|(name, _)| name.as_os_str() == OsStr::new("GIT_CONFIG_COUNT"))
            .map(|(_, value)| value.to_string_lossy().into_owned())
            .or_else(|| std::env::var("GIT_CONFIG_COUNT").ok());
        let index = configured_count
            .and_then(|value| value.parse::<u32>().ok())
            .unwrap_or(0);
        let next = index.saturating_add(1);
        return self
            .with_env("GIT_CONFIG_COUNT", next.to_string())
            .with_env(format!("GIT_CONFIG_KEY_{index}"), key)
            .with_env(format!("GIT_CONFIG_VALUE_{index}"), value);
    }

    /// 创建一个使用此 executable 的 Git 命令。
    pub fn command(&self) -> Command {
        let mut command = Command::new(&self.path);
        for (key, value) in &self.env {
            command.env(key, value);
        }
        return command;
    }
}

impl Default for GitExecutable {
    fn default() -> Self {
        return Self::system();
    }
}

/// 单条命令的输出上限，避免异常输出占满内存；超出的部分截断。
const MAX_OUTPUT: usize = 8 * 1024 * 1024;
/// 展示在错误里的 stderr 长度上限。
pub(crate) const MAX_DETAIL: usize = 4096;

/// 在 `directory` 里运行 `git args...`，返回 stdout。
pub fn run_git(directory: &Path, args: &[&str]) -> Result<Vec<u8>, GitError> {
    return run_git_with(&GitExecutable::system(), directory, args);
}

/// 在 `directory` 里运行指定 Git 并返回 stdout。
pub(crate) fn run_git_with(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
) -> Result<Vec<u8>, GitError> {
    return run_git_inner(executable, directory, args, true, None);
}

/// 运行允许某个非零退出码的 Git 命令；`diff --no-index` 找到差异时会返回 1。
pub(crate) fn run_git_allow_exit_code_with(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
    allowed_exit_code: i32,
) -> Result<Vec<u8>, GitError> {
    return run_git_inner(executable, directory, args, true, Some(allowed_exit_code));
}

pub(crate) fn run_git_full_allow_exit_code_with(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
    allowed_exit_code: i32,
) -> Result<Vec<u8>, GitError> {
    return run_git_inner(executable, directory, args, false, Some(allowed_exit_code));
}

pub(crate) fn run_git_full_with(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
) -> Result<Vec<u8>, GitError> {
    return run_git_inner(executable, directory, args, false, None);
}

fn run_git_inner(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
    limit_stdout: bool,
    allowed_exit_code: Option<i32>,
) -> Result<Vec<u8>, GitError> {
    let program = executable.path().display().to_string();
    let mut command = executable.command();
    command
        .arg("-C")
        .arg(directory)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0");
    let cancellation = READ_CANCELLATION.with(|slot| slot.borrow().clone());
    let output = match cancellation {
        Some(cancellation) => cancellable_output(&mut command, directory, &cancellation),
        None => observed_output(&mut command, Some(directory)),
    }
    .map_err(|error| GitError::Spawn {
        program: program.clone(),
        reason: error.to_string(),
    })?;
    if !output.status.success()
        && (output.status.code() != allowed_exit_code || !output.stderr.is_empty())
    {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = truncate(&detail, MAX_DETAIL);
        let joined = args.join(" ");
        // `rev-parse --show-toplevel` 在非仓库目录失败属于正常探测，调用方
        // 需要区分“不是仓库”和“命令出错”，因此这里保留原始错误。
        return Err(GitError::CommandFailed {
            program,
            args: joined,
            code: output.status.code(),
            detail,
        });
    }
    let mut stdout = output.stdout;
    if limit_stdout {
        stdout.truncate(MAX_OUTPUT);
    }
    return Ok(stdout);
}

/// 大文件预览以文件作为 stdout，保留流式写入和请求取消。
pub(crate) fn read_status(command: &mut Command) -> std::io::Result<std::process::ExitStatus> {
    let cancellation = READ_CANCELLATION.with(|slot| slot.borrow().clone());
    let Some(cancellation) = cancellation else {
        return command.status();
    };
    if cancellation.is_cancelled() {
        return Err(read_cancelled());
    }
    configure_read_process(command);
    let mut child = command.spawn()?;
    loop {
        if cancellation.is_cancelled() {
            stop_read_process(&mut child);
            return Err(read_cancelled());
        }
        if let Some(status) = child.try_wait()? {
            return Ok(status);
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

fn read_cancelled() -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::Interrupted, "Git read cancelled")
}

fn configure_read_process(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
}

fn stop_read_process(child: &mut std::process::Child) {
    #[cfg(unix)]
    unsafe {
        // Git 及其子进程在本次读取的独立进程组中。
        libc::kill(-(child.id() as libc::pid_t), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn cancellable_output(
    command: &mut Command,
    directory: &Path,
    cancellation: &ReadCancellation,
) -> std::io::Result<std::process::Output> {
    use std::io::{self, Read};
    use std::process::{Output, Stdio};

    if cancellation.is_cancelled() {
        return Err(read_cancelled());
    }
    configure_read_process(command);
    let invocation = Invocation::new(command, Some(directory));
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    fn drain(mut pipe: impl Read) -> io::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        pipe.read_to_end(&mut bytes)?;
        Ok(bytes)
    }
    std::thread::scope(|scope| {
        let stdout = child.stdout.take().expect("piped stdout");
        let stderr = child.stderr.take().expect("piped stderr");
        let out = scope.spawn(move || drain(stdout));
        let err = scope.spawn(move || drain(stderr));
        let status = loop {
            if cancellation.is_cancelled() {
                stop_read_process(&mut child);
                if let Some(invocation) = invocation {
                    invocation.finish(None, true, &[], &[], false);
                }
                return Err(read_cancelled());
            }
            if let Some(status) = child.try_wait()?
                && out.is_finished()
                && err.is_finished()
            {
                break status;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        let stdout = out
            .join()
            .map_err(|_| io::Error::other("Git stdout reader failed"))??;
        let stderr = err
            .join()
            .map_err(|_| io::Error::other("Git stderr reader failed"))??;
        if let Some(invocation) = invocation {
            invocation.finish(status.code(), false, &stdout, &stderr, false);
        }
        Ok(Output {
            status,
            stdout,
            stderr,
        })
    })
}

pub(crate) fn run_git_combined_with_executable_env(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<String, GitError> {
    let program = executable.path().display().to_string();
    let mut command = executable.command();
    command
        .arg("-C")
        .arg(directory)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0");
    for (key, value) in envs {
        command.env(key, value);
    }
    let output =
        observed_output(&mut command, Some(directory)).map_err(|error| GitError::Spawn {
            program: program.clone(),
            reason: error.to_string(),
        })?;
    let mut text = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if !stderr.trim().is_empty() {
        text.push_str(stderr.as_str());
    }
    if !output.status.success() {
        return Err(GitError::CommandFailed {
            program,
            args: args.join(" "),
            code: output.status.code(),
            detail: truncate(text.trim(), MAX_DETAIL),
        });
    }
    return Ok(text);
}

pub(crate) fn run_git_combined_with_executable(
    executable: &GitExecutable,
    directory: &Path,
    args: &[&str],
) -> Result<String, GitError> {
    let program = executable.path().display().to_string();
    let mut command = executable.command();
    command
        .arg("-C")
        .arg(directory)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0");
    let output =
        observed_output(&mut command, Some(directory)).map_err(|error| GitError::Spawn {
            program: program.clone(),
            reason: error.to_string(),
        })?;
    let mut text = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if !stderr.trim().is_empty() {
        text.push_str(stderr.as_str());
    }
    if !output.status.success() {
        return Err(GitError::CommandFailed {
            program,
            args: args.join(" "),
            code: output.status.code(),
            detail: truncate(text.trim(), MAX_DETAIL),
        });
    }
    return Ok(text);
}

/// reflog 主题里动作与说明之间的分隔符（`": "`）。
pub(crate) fn portable_separator() -> &'static str {
    return ": ";
}

pub(crate) fn truncate(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_string();
    }
    let kept: String = text.chars().take(limit).collect();
    return format!("{}…", kept);
}

/// Captures a completed Git invocation before callers interpret or truncate its output.
pub struct CommandRecord {
    pub directory: Option<PathBuf>,
    pub program: OsString,
    pub args: Vec<OsString>,
    pub started: std::time::SystemTime,
    pub elapsed: std::time::Duration,
    pub code: Option<i32>,
    pub cancelled: bool,
}

type Observer = dyn Fn(CommandRecord, &[u8], &[u8], bool) + Send + Sync;
static OBSERVER: std::sync::OnceLock<Box<Observer>> = std::sync::OnceLock::new();

pub fn observe_commands(
    observer: impl Fn(CommandRecord, &[u8], &[u8], bool) + Send + Sync + 'static,
) {
    let _ = OBSERVER.set(Box::new(observer));
}

thread_local! {
    static OBSERVATION_PAUSED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Excludes synchronous repository maintenance performed by the application.
pub fn without_command_observation<T>(run: impl FnOnce() -> T) -> T {
    struct Restore(bool);
    impl Drop for Restore {
        fn drop(&mut self) {
            OBSERVATION_PAUSED.set(self.0);
        }
    }
    let _restore = Restore(OBSERVATION_PAUSED.replace(true));
    run()
}

pub(crate) struct Invocation {
    record: CommandRecord,
    start: std::time::Instant,
}

impl Invocation {
    pub(crate) fn new(command: &Command, directory: Option<&Path>) -> Option<Self> {
        OBSERVER.get()?;
        if OBSERVATION_PAUSED.get() {
            return None;
        }
        Some(Self {
            record: CommandRecord {
                directory: directory.map(Path::to_path_buf),
                program: command.get_program().to_owned(),
                args: command.get_args().map(OsStr::to_owned).collect(),
                started: std::time::SystemTime::now(),
                elapsed: Default::default(),
                code: None,
                cancelled: false,
            },
            start: std::time::Instant::now(),
        })
    }

    pub(crate) fn finish(
        mut self,
        code: Option<i32>,
        cancelled: bool,
        stdout: &[u8],
        stderr: &[u8],
        truncated: bool,
    ) {
        self.record.elapsed = self.start.elapsed();
        self.record.code = code;
        self.record.cancelled = cancelled;
        if let Some(observer) = OBSERVER.get() {
            observer(self.record, stdout, stderr, truncated);
        }
    }
}

pub fn observed_output(
    command: &mut Command,
    directory: Option<&Path>,
) -> std::io::Result<std::process::Output> {
    let invocation = Invocation::new(command, directory);
    let result = command.output();
    if let Some(invocation) = invocation {
        match &result {
            Ok(output) => invocation.finish(
                output.status.code(),
                false,
                &output.stdout,
                &output.stderr,
                false,
            ),
            Err(error) => invocation.finish(None, false, &[], error.to_string().as_bytes(), false),
        }
    }
    result
}

#[cfg(all(test, unix))]
mod cancellation_tests {
    use super::*;

    #[test]
    fn cancelled_read_reaps_the_git_process_group() {
        let directory =
            std::env::temp_dir().join(format!("gitui-cancel-read-{}", std::process::id()));
        std::fs::create_dir(&directory).unwrap();
        let started = directory.join("started");
        let cancellation = ReadCancellation::default();
        let read = cancellation.clone();
        let workdir = directory.clone();
        let worker = std::thread::spawn(move || {
            let mut command = Command::new("/bin/sh");
            command
                .current_dir(&workdir)
                .args(["-c", "sleep 15 & echo $! > started; wait"]);
            cancellable_output(&mut command, &workdir, &read)
        });
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        while !started.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        let did_start = started.exists();
        cancellation.cancel();
        let result = worker.join().unwrap();
        std::fs::remove_dir_all(directory).unwrap();
        assert!(did_start);
        assert_eq!(result.unwrap_err().kind(), std::io::ErrorKind::Interrupted);
        assert!(std::time::Instant::now() < deadline);
    }
}
