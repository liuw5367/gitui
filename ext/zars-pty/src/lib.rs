use nsh_core::prelude::*;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::{
    cell::RefCell,
    io::{Read, Write},
    thread,
};

#[native_module("zars-pty")]
fn native(registry: &mut Registry) {
    registry.module::<Pty>();
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    input: std::sync::mpsc::SyncSender<String>,
    output: async_channel::Receiver<String>,
}
thread_local! { static SESSION:RefCell<Option<Session>>=const {RefCell::new(None)}; }

impl Drop for Session {
    fn drop(&mut self) {
        self.output.close();
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
    }
}

fn size(cols: u32, rows: u32) -> PtySize {
    PtySize {
        cols: cols.clamp(1, 32767) as u16,
        rows: rows.clamp(1, 32767) as u16,
        ..Default::default()
    }
}

#[cfg(unix)]
fn shell() -> CommandBuilder {
    let path = CommandBuilder::new_default_prog().get_shell();
    let mut cmd = CommandBuilder::new(if path.is_empty() { "/bin/zsh" } else { &path });
    cmd.arg("-l");
    cmd
}

// 保留跨读取边界的 UTF-8 字符。限制积压，避免大输出占满内存。
fn stream(mut reader: impl Read, tx: async_channel::Sender<String>) {
    let mut decoder = encoding_rs::UTF_8.new_decoder_without_bom_handling();
    let mut buf = [0; 16384];
    loop {
        let n = match reader.read(&mut buf) {
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => 0,
        };
        let mut data = String::with_capacity(decoder.max_utf8_buffer_length(n).unwrap());
        let _ = decoder.decode_to_string(&buf[..n], &mut data, n == 0);
        if (!data.is_empty() && tx.send_blocking(data).is_err()) || n == 0 {
            break;
        }
    }
}

/// 当前应用的交互式终端。
#[module]
pub struct Pty;
#[module]
impl Pty {
    /// 在仓库根目录创建唯一会话。
    pub fn start(root: String, cols: u32, rows: u32) -> Result<(), String> {
        SESSION.with(|cell| {
            let mut state = cell.borrow_mut();
            if state.is_some() {
                return Err("Terminal already running".into());
            }
            let path = std::path::Path::new(&root);
            if !path.is_absolute() || !path.is_dir() {
                return Err("Invalid repository directory".into());
            }
            let pair = native_pty_system()
                .openpty(size(cols, rows))
                .map_err(|e| e.to_string())?;
            let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
            let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
            let mut cmd = shell();
            cmd.cwd(path);
            cmd.env("TERM", "xterm-256color");
            let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
            drop(pair.slave);
            let (tx, output) = async_channel::bounded(32);
            let (input, rx) = std::sync::mpsc::sync_channel::<String>(256);
            *state = Some(Session {
                master: pair.master,
                child,
                input,
                output,
            });
            thread::spawn(move || stream(reader, tx));
            thread::spawn(move || {
                for text in rx {
                    if writer
                        .write_all(text.as_bytes())
                        .and_then(|_| writer.flush())
                        .is_err()
                    {
                        break;
                    }
                }
            });
            Ok(())
        })
    }
    /// 等待下一段 UTF-8 输出，流结束返回 null。
    pub async fn read() -> Option<String> {
        let output = SESSION.with(|cell| cell.borrow().as_ref().map(|s| s.output.clone()))?;
        output.recv().await.ok()
    }
    /// 将输入和终端查询响应交给写线程。
    pub fn write(data: String) -> Result<(), String> {
        SESSION.with(|cell| {
            if let Some(s) = cell.borrow().as_ref() {
                s.input.try_send(data).map_err(|e| e.to_string())
            } else {
                Ok(())
            }
        })
    }
    /// 按字符列数和行数同步终端大小。
    pub fn resize(cols: u32, rows: u32) -> Result<(), String> {
        SESSION.with(|cell| {
            if let Some(s) = cell.borrow().as_ref() {
                s.master.resize(size(cols, rows)).map_err(|e| e.to_string())
            } else {
                Ok(())
            }
        })
    }
    /// 关闭通道并回收子进程。
    pub fn close() {
        SESSION.with(|cell| {
            cell.take();
        });
    }
}

#[cfg(windows)]
fn shell() -> CommandBuilder {
    CommandBuilder::new_default_prog()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[test]
    fn interactive_session() {
        let root = std::env::temp_dir().canonicalize().unwrap();
        let path = root.to_str().unwrap().to_owned();
        Pty::start(path.clone(), 80, 24).unwrap();
        assert!(Pty::start(path.clone(), 80, 24).is_err());
        Pty::resize(112, 37).unwrap();
        Pty::write("pwd -P; stty size; printf 'zars-%s\\n' 中文; exit\r".into()).unwrap();
        let rx = SESSION.with(|cell| cell.borrow().as_ref().unwrap().output.clone());
        let mut text = String::new();
        for _ in 0..500 {
            while let Ok(chunk) = rx.try_recv() {
                text.push_str(&chunk);
            }
            if rx.is_closed() {
                break;
            }
            thread::sleep(std::time::Duration::from_millis(20));
        }
        Pty::close();
        assert!(text.contains(&path));
        assert!(text.contains("37 112"));
        assert!(text.contains("zars-中文"));
    }
}
