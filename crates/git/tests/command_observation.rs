use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

#[test]
fn observes_real_git_commands_and_background_results() {
    let directory = std::env::temp_dir().join(format!(
        "gitui-command-observation-{}-{}",
        std::process::id(),
        SystemTime::UNIX_EPOCH.elapsed().unwrap().as_nanos()
    ));
    fs::create_dir_all(&directory).unwrap();
    let invocations = Arc::new(Mutex::new(Vec::new()));
    let collected = invocations.clone();
    git::observe_commands(move |record, stdout, stderr, _| {
        collected
            .lock()
            .unwrap()
            .push((record, stdout.to_vec(), stderr.to_vec()));
    });
    git::run_git(&directory, &["init"]).unwrap();
    git::run_git(&directory, &["rev-parse", "--verify", "refs/heads/missing"]).unwrap_err();

    let clone = |name: &str| {
        git::start_clone(
            directory.to_str().unwrap(),
            directory.join(name).to_str().unwrap(),
            &git::CloneOptions::default(),
        )
        .unwrap()
    };
    let mut completed = clone("completed");
    let timeout = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(result) = completed.try_finish() {
            result.unwrap();
            break;
        }
        assert!(Instant::now() < timeout, "clone did not finish");
        std::thread::sleep(Duration::from_millis(10));
    }
    clone("cancelled").cancel().unwrap();

    fs::remove_dir_all(&directory).unwrap();
    let entries = invocations.lock().unwrap();
    assert_eq!(entries.len(), 4);
    let (init, stdout, _) = &entries[0];
    assert_eq!(init.directory.as_deref(), Some(directory.as_path()));
    assert_eq!(init.args.last().unwrap(), "init");
    assert_eq!(init.code, Some(0));
    assert!(!stdout.is_empty());
    assert_ne!(entries[1].0.code, Some(0));
    assert!(!entries[1].2.is_empty());
    let (clone, _, stderr) = &entries[2];
    assert_eq!(
        clone.directory.as_deref(),
        Some(directory.join("completed").as_path())
    );
    assert!(clone.args.iter().any(|argument| argument == "clone"));
    assert_eq!(clone.code, Some(0));
    assert!(!stderr.is_empty());
    assert!(entries[3].0.cancelled);
    assert_eq!(
        entries[3]
            .0
            .directory
            .as_deref()
            .and_then(Path::file_name)
            .unwrap(),
        "cancelled"
    );
}
