use std::process::ExitCode;

#[allow(dead_code)]
#[path = "../askpass_helper.rs"]
mod askpass_helper;

fn main() -> ExitCode {
    return match askpass_helper::run_askpass_helper() {
        Some(0) => ExitCode::SUCCESS,
        Some(code) => ExitCode::from(code.clamp(0, 255) as u8),
        None => {
            eprintln!("gitui-askpass must be launched by Git or OpenSSH");
            ExitCode::FAILURE
        }
    };
}
