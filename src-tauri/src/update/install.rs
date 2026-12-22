use super::{CURRENT, LIMIT, verify};
use semver::Version;
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{self, Cursor, Read, Write},
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::Duration,
};

const EXE: &str = "Folio.exe";
const WORKER: &str = "worker.exe";
const PREFIX: &str = ".folio-update-";
const PAUSE: Duration = Duration::from_millis(100);
const FILES: [&str; 5] = [
    "LICENSE",
    "README.txt",
    "THIRD_PARTY_NOTICES.txt",
    "licenses",
    EXE,
];

fn invalid() -> io::Error {
    io::Error::other("无效的升级包或目录")
}
pub(super) fn portable() -> bool {
    env::current_exe()
        .ok()
        .and_then(|p| p.file_name().map(|s| s == EXE))
        .unwrap_or(false)
}
fn stage_dir(base: &Path) -> io::Result<PathBuf> {
    let mut random = [0; 16];
    aws_lc_rs::rand::fill(&mut random).map_err(|_| invalid())?;
    let stage = base.join(format!("{PREFIX}{:032x}", u128::from_le_bytes(random)));
    fs::create_dir(&stage)?;
    Ok(stage)
}
fn is_stage(name: &str) -> bool {
    name.strip_prefix(PREFIX)
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
}
fn write(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut file = File::create_new(path)?;
    file.write_all(data)?;
    file.sync_all()
}

// Only the publisher's portable layout is accepted. No entry can address data,
// the parent directory, a Windows alternate stream, or a new top-level file.
fn extract(bytes: &[u8], dest: &Path) -> io::Result<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| invalid())?;
    if zip.len() > 6000 {
        return Err(invalid());
    }
    fs::create_dir(dest)?;
    let mut remaining = 256 * 1024 * 1024u64;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|_| invalid())?;
        let raw = entry.name().map_err(|_| invalid())?.into_owned();
        let name = raw.strip_prefix("Folio/").ok_or_else(invalid)?;
        if !entry.is_file()
            || entry.is_symlink()
            || entry.size() > remaining
            || !(FILES.contains(&name) || name.starts_with("licenses/"))
            || name
                .split('/')
                .any(|s| s.is_empty() || s.ends_with(['.', ' ']) || s.contains(['\\', ':', '\0']))
        {
            return Err(invalid());
        }
        let path = dest.join(name);
        fs::create_dir_all(path.parent().ok_or_else(invalid)?)?;
        let mut out = File::create_new(path)?;
        let size = entry.size();
        let copied = io::copy(&mut entry.by_ref().take(size + 1), &mut out)?;
        if copied != size {
            return Err(invalid());
        }
        remaining -= copied;
        if name == EXE {
            out.sync_all()?;
        }
    }
    for name in FILES {
        let path = dest.join(name);
        if (name == "licenses" && !path.is_dir())
            || (name != "licenses" && (!path.is_file() || path.metadata()?.len() == 0))
        {
            return Err(invalid());
        }
    }
    Ok(())
}

pub(super) fn prepare(version: &str, bytes: &[u8], sig: &[u8]) -> io::Result<()> {
    if !portable() {
        return Err(invalid());
    }
    let exe = env::current_exe()?;
    let base = exe.parent().ok_or_else(invalid)?;
    let stage = stage_dir(base)?;
    let result = (|| {
        write(&stage.join("package.zip"), bytes)?;
        write(&stage.join("package.sig"), sig)?;
        fs::copy(&exe, stage.join(WORKER))?;
        Command::new(stage.join(WORKER))
            .current_dir(base)
            .args(["--folio-update", version])
            .spawn()?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(stage);
    }
    result
}

// A worker cannot replace the running Windows executable until the old app has
// closed its WebView and released the directory lock.
fn wait_for_exit(base: &Path) -> io::Result<File> {
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .open(base.join("data.lock"))?;
    for _ in 0..300 {
        if lock.try_lock().is_ok() {
            return Ok(lock);
        }
        thread::sleep(PAUSE);
    }
    Err(io::Error::other("旧版本未退出"))
}

fn launch(base: &Path, stage: &Path, status: &str) -> io::Result<()> {
    let mut child = Command::new(base.join(EXE))
        .current_dir(base)
        .arg(status)
        .arg(stage.file_name().ok_or_else(invalid)?)
        .spawn()?;
    if status == "--folio-rollback" {
        return Ok(());
    }
    for _ in 0..600 {
        if child.try_wait()?.is_some() {
            return Err(invalid());
        }
        if stage.join("ready").is_file() {
            return Ok(());
        }
        thread::sleep(PAUSE);
    }
    child.kill()?;
    child.wait()?;
    Err(io::Error::other("新版本启动超时"))
}

// Rename only known application assets on the same volume. Preserve backups
// if restoration itself fails, so a locked file cannot destroy the old copy.
fn swap(base: &Path, work: &Path, start: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    let backup = work.join("previous");
    let incoming = work.join("incoming");
    fs::create_dir(&backup)?;
    let mut moves = Vec::new();
    let mut rename = |from: PathBuf, to: PathBuf| -> io::Result<()> {
        fs::rename(&from, &to)?;
        moves.push((from, to));
        Ok(())
    };
    let result = (|| {
        for name in FILES {
            let target = base.join(name);
            if target.try_exists()? {
                crate::storage::plain(&target)?;
                if target.is_dir() != (name == "licenses") {
                    return Err(invalid());
                }
                rename(target.clone(), backup.join(name))?;
            }
            rename(incoming.join(name), target)?;
        }
        start()
    })();
    if result.is_err() {
        let mut failed = false;
        for (from, to) in moves.into_iter().rev() {
            if fs::rename(to, from).is_err() {
                failed = true;
            }
        }
        if !failed {
            fs::remove_dir(backup)?;
        }
    }
    result
}

fn apply(stage: &Path, base: &Path, version: &str, lock: File) -> io::Result<()> {
    let target = Version::parse(version).map_err(|_| invalid())?;
    if !target
        .cmp_precedence(&Version::parse(CURRENT).unwrap())
        .is_gt()
    {
        return Err(invalid());
    }
    let mut bytes = Vec::new();
    File::open(stage.join("package.zip"))?
        .take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)?;
    let mut sig = [0; 64];
    File::open(stage.join("package.sig"))?.read_exact(&mut sig)?;
    if bytes.len() > LIMIT {
        return Err(invalid());
    }
    verify(version, &bytes, &sig).map_err(|_| invalid())?;
    let work = stage_dir(stage)?;
    let result = extract(&bytes, &work.join("incoming")).and_then(|_| {
        swap(base, &work, || {
            drop(lock);
            launch(base, stage, "--folio-updated")
        })
    });
    if result.is_ok() || !work.join("previous").exists() {
        let _ = fs::remove_dir_all(work);
    }
    result
}

fn run_worker(version: &str) -> io::Result<()> {
    let exe = env::current_exe()?;
    let stage = exe.parent().ok_or_else(invalid)?;
    if exe.file_name().and_then(|n| n.to_str()) != Some(WORKER)
        || !stage
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(is_stage)
    {
        return Err(invalid());
    }
    let base = stage.parent().ok_or_else(invalid)?;
    let lock = wait_for_exit(base)?;
    if fs::read(base.join(EXE))? != fs::read(&exe)? {
        return Err(invalid());
    }
    if apply(stage, base, version, lock).is_err() {
        launch(base, stage, "--folio-rollback")?;
    }
    for file in ["package.zip", "package.sig", "ready"] {
        let _ = fs::remove_file(stage.join(file));
    }
    Ok(())
}

pub fn worker() -> bool {
    let mut args = env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--folio-update")) {
        return false;
    }
    if let Some(version) = args.next().and_then(|v| v.into_string().ok()) {
        if let Err(e) = run_worker(&version) {
            eprintln!("Folio update: {e}");
        }
    }
    true
}

// The Vue app acknowledges a successful launch only after mounting.
#[tauri::command]
pub fn startup() -> Option<String> {
    let mut args = env::args_os().skip(1);
    let status = args.next()?.into_string().ok()?;
    let name = args.next()?.into_string().ok()?;
    if !is_stage(&name) || !matches!(status.as_str(), "--folio-updated" | "--folio-rollback") {
        return None;
    }
    let stage = env::current_exe().ok()?.parent()?.join(name);
    crate::storage::plain(&stage).ok()?;
    let success = status == "--folio-updated";
    if success {
        write(&stage.join("ready"), b"ok").ok()?;
    }
    thread::spawn(move || {
        for _ in 0..600 {
            thread::sleep(PAUSE);
            if fs::remove_file(stage.join(WORKER)).is_ok() {
                let _ = fs::remove_dir(stage);
                break;
            }
        }
    });
    Some(if success {
        format!("已升级至 v{CURRENT}")
    } else {
        "升级失败，已恢复原版本。".into()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires the signed release ZIP"]
    fn signed_portable_package() {
        let release = Path::new(env!("CARGO_MANIFEST_DIR")).join("../release");
        let name = super::super::filename(CURRENT);
        let mut bytes = fs::read(release.join(&name)).unwrap();
        let sig = fs::read(release.join(format!("{name}.sig"))).unwrap();
        verify(CURRENT, &bytes, &sig).unwrap();
        assert!(verify("0.0.0-invalid", &bytes, &sig).is_err());
        let base = stage_dir(&env::temp_dir()).unwrap();
        let work = stage_dir(&base).unwrap();
        extract(&bytes, &work.join("incoming")).unwrap();
        write(&base.join(EXE), b"old").unwrap();
        fs::create_dir(base.join("data")).unwrap();
        write(&base.join("data/progress"), b"saved").unwrap();
        swap(&base, &work, || Ok(())).unwrap();
        assert!(fs::read(base.join(EXE)).unwrap().starts_with(b"MZ"));
        assert_eq!(fs::read(base.join("data/progress")).unwrap(), b"saved");
        fs::remove_dir_all(base).unwrap();
        bytes[0] ^= 1;
        assert!(verify(CURRENT, &bytes, &sig).is_err());
    }
    #[test]
    fn install_and_rollback_preserve_data() {
        for fail in [true, false] {
            let base = stage_dir(&env::temp_dir()).unwrap();
            let work = stage_dir(&base).unwrap();
            let new = work.join("incoming");
            fs::create_dir(&new).unwrap();
            for folder in [&base, &new] {
                fs::create_dir(folder.join("licenses")).unwrap();
                for file in FILES.iter().filter(|n| **n != "licenses") {
                    write(
                        &folder.join(file),
                        if folder == &base { b"old" } else { b"new" },
                    )
                    .unwrap();
                }
            }
            for path in [
                "data/webview/book",
                "data/config/translation.json",
                "data/exports/list",
                "unknown.epub",
            ] {
                fs::create_dir_all(base.join(path).parent().unwrap()).unwrap();
                write(&base.join(path), b"saved").unwrap();
            }
            let result = swap(&base, &work, || if fail { Err(invalid()) } else { Ok(()) });
            assert_eq!(result.is_err(), fail);
            assert_eq!(
                fs::read(base.join(EXE)).unwrap(),
                if fail { b"old" } else { b"new" }
            );
            for path in [
                "data/webview/book",
                "data/config/translation.json",
                "data/exports/list",
                "unknown.epub",
            ] {
                assert_eq!(fs::read(base.join(path)).unwrap(), b"saved");
            }
            fs::remove_dir_all(base).unwrap();
        }
    }
}
