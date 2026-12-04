use std::io;

#[cfg(unix)]
use std::io::{Read, Write};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(unix)]
use std::path::Path;

pub(crate) const MAX_PROMPT_BYTES: usize = 64 * 1024;

#[cfg(unix)]
pub(crate) fn read_frame(stream: &mut UnixStream) -> io::Result<Vec<u8>> {
    let mut length = [0_u8; 4];
    stream.read_exact(&mut length)?;
    let length = u32::from_be_bytes(length) as usize;
    if length > MAX_PROMPT_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "AskPass prompt is too long",
        ));
    }
    let mut bytes = vec![0; length];
    stream.read_exact(&mut bytes)?;
    return Ok(bytes);
}

#[cfg(unix)]
pub(crate) fn write_frame(stream: &mut UnixStream, bytes: &[u8]) -> io::Result<()> {
    if bytes.len() > MAX_PROMPT_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "AskPass value is too long",
        ));
    }
    stream.write_all(&(bytes.len() as u32).to_be_bytes())?;
    stream.write_all(bytes)?;
    return Ok(());
}

#[cfg(unix)]
pub(crate) fn write_response(stream: &mut UnixStream, response: Option<String>) -> io::Result<()> {
    match response {
        Some(answer) if answer.len() <= MAX_PROMPT_BYTES => {
            stream.write_all(&[1])?;
            return write_frame(stream, answer.as_bytes());
        }
        _ => {
            stream.write_all(&[0])?;
            stream.write_all(&0_u32.to_be_bytes())?;
            return Ok(());
        }
    }
}

#[cfg(unix)]
pub(crate) fn helper_answer(socket: &Path, prompt: &str) -> io::Result<Option<String>> {
    if prompt.len() > MAX_PROMPT_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "AskPass prompt is too long",
        ));
    }
    let mut stream = UnixStream::connect(socket)?;
    write_frame(&mut stream, prompt.as_bytes())?;
    let mut status = [0_u8; 1];
    stream.read_exact(&mut status)?;
    let response = read_frame(&mut stream)?;
    if status[0] != 1 {
        return Ok(None);
    }
    return String::from_utf8(response)
        .map(Some)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error));
}

/// Return `Some(exit_code)` when this process was launched by Git/OpenSSH as AskPass.
pub fn run_askpass_helper() -> Option<i32> {
    let socket = std::env::var_os("GITUI_ASKPASS_SOCKET")?;
    let mut args = std::env::args_os();
    let _program = args.next();
    let prompt = args.next()?;
    if args.next().is_some() {
        return Some(1);
    }
    #[cfg(unix)]
    {
        let answer = helper_answer(Path::new(&socket), prompt.to_string_lossy().as_ref());
        return match answer {
            Ok(Some(answer)) => {
                let mut stdout = io::stdout().lock();
                if stdout.write_all(answer.as_bytes()).is_ok()
                    && stdout.write_all(b"\n").is_ok()
                    && stdout.flush().is_ok()
                {
                    Some(0)
                } else {
                    Some(1)
                }
            }
            Ok(None) | Err(_) => Some(1),
        };
    }
    #[cfg(not(unix))]
    {
        let _ = (socket, prompt);
        return Some(1);
    }
}
