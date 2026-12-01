fn main() {
    #[cfg(all(target_os = "macos", debug_assertions))]
    nsh_app::verify_projected_text_on_main_thread();
}
