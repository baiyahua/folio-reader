use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tauri::{Manager, State};

pub struct Storage {
    pub root: PathBuf,
    // Keep the OS lock until process exit. It is released even after a crash.
    _lock: File,
}

#[derive(Serialize, Deserialize)]
struct Migration {
    version: u8,
    identifier: String,
    complete: bool,
}

fn invalid(message: &str) -> io::Error {
    io::Error::other(message)
}

pub(crate) fn plain(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(invalid("数据目录含链接或重解析点，已停止迁移"));
        }
    }
    if meta.file_type().is_symlink() {
        return Err(invalid("数据目录含符号链接，已停止迁移"));
    }
    Ok(())
}

fn read_exclusive(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    options.open(path).map_err(|e| {
        invalid(&format!(
            "无法读取旧数据（请先关闭旧版 Folio 及其 WebView2 进程）：{e}"
        ))
    })
}

fn copy_tree(source: &Path, dest: &Path) -> io::Result<()> {
    plain(source)?;
    fs::create_dir(dest)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let from = entry.path();
        let to = dest.join(entry.file_name());
        plain(&from)?;
        if entry.file_type()?.is_dir() {
            copy_tree(&from, &to)?;
        } else if entry.file_type()?.is_file() {
            let mut input = read_exclusive(&from)?;
            let mut output = OpenOptions::new().write(true).create_new(true).open(&to)?;
            io::copy(&mut input, &mut output)?;
            output.sync_all()?;
        } else {
            return Err(invalid("旧数据中存在不支持的文件类型"));
        }
    }
    Ok(())
}

fn equal_tree(source: &Path, dest: &Path, exact: bool) -> io::Result<()> {
    plain(source)?;
    plain(dest)?;
    let source_names: std::collections::BTreeSet<_> = fs::read_dir(source)?
        .map(|e| e.map(|e| e.file_name()))
        .collect::<io::Result<_>>()?;
    let dest_names: std::collections::BTreeSet<_> = fs::read_dir(dest)?
        .map(|e| e.map(|e| e.file_name()))
        .collect::<io::Result<_>>()?;
    if (exact && source_names != dest_names) || !source_names.is_subset(&dest_names) {
        return Err(invalid("迁移校验失败：目录内容不同，旧数据未删除"));
    }
    for name in source_names {
        let from = source.join(&name);
        let to = dest.join(&name);
        plain(&from)?;
        plain(&to)?;
        if from.is_dir() && to.is_dir() {
            equal_tree(&from, &to, exact)?;
        } else if from.is_file() && to.is_file() {
            let mut a = read_exclusive(&from)?;
            let mut b = File::open(&to)?;
            if a.metadata()?.len() != b.metadata()?.len() {
                return Err(invalid("迁移校验失败：文件长度不同"));
            }
            let mut aa = [0u8; 65536];
            let mut bb = [0u8; 65536];
            loop {
                let n = a.read(&mut aa)?;
                if n == 0 {
                    break;
                }
                b.read_exact(&mut bb[..n])?;
                if aa[..n] != bb[..n] {
                    return Err(invalid("迁移校验失败：文件内容不同"));
                }
            }
        } else {
            return Err(invalid("迁移校验失败：文件类型不同"));
        }
    }
    Ok(())
}

fn write_marker(root: &Path, identifier: &str, complete: bool) -> io::Result<()> {
    let bytes = serde_json::to_vec_pretty(&Migration {
        version: 1,
        identifier: identifier.into(),
        complete,
    })?;
    let path = root.join("migration.json");
    let mut file = File::create(root.join("migration.json.tmp"))?;
    file.write_all(&bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(root.join("migration.json.tmp"), path)
}

impl Storage {
    pub fn prepare(exe: &Path, identifier: &str, roaming: &Path, local: &Path) -> io::Result<Self> {
        let base = exe
            .parent()
            .ok_or_else(|| invalid("无法确定应用所在目录"))?;
        let root = base.join("data");
        let stage = base.join("data.migrating");
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(base.join("data.lock"))
            .map_err(|_| invalid("应用目录不可写，请将 Folio 放到有写入权限的目录"))?;
        lock.try_lock()
            .map_err(|_| invalid("此目录的 Folio 已在运行，请先关闭再启动"))?;
        // Only the identifier-derived, exact legacy application directories are eligible.
        for source in [roaming, local] {
            if source.file_name().and_then(|n| n.to_str()) != Some(identifier)
                || !source.is_absolute()
            {
                return Err(invalid("旧数据路径与应用标识不匹配"));
            }
            if source.exists() {
                plain(source)?;
            }
        }
        if root.exists() {
            plain(&root)?;
        } else {
            if stage.exists() {
                plain(&stage)?;
                let owner: Migration =
                    serde_json::from_slice(&fs::read(stage.join("migration.json"))?)?;
                if owner.identifier != identifier || owner.version != 1 || owner.complete {
                    return Err(invalid("暂存目录归属不明，已停止迁移且未删除数据"));
                }
                // This stage is owned by this migration, has never been opened by
                // WebView2, and legacy sources have not been deleted before publish.
                // Check the whole tree for links before removing only this scratch copy.
                fn check_tree(path: &Path) -> io::Result<()> {
                    plain(path)?;
                    if path.is_dir() {
                        for entry in fs::read_dir(path)? {
                            check_tree(&entry?.path())?;
                        }
                    }
                    Ok(())
                }
                check_tree(&stage)?;
                fs::remove_dir_all(&stage)?;
            }
            fs::create_dir(&stage)?;
            write_marker(&stage, identifier, false)?;
            let copied = (|| {
                for (source, name) in [(roaming, "config"), (local, "webview")] {
                    let dest = stage.join(name);
                    if source.exists() {
                        copy_tree(source, &dest)?;
                        equal_tree(source, &dest, true)?;
                    } else {
                        fs::create_dir(&dest)?;
                    }
                }
                fs::create_dir(stage.join("exports"))?;
                write_marker(&stage, identifier, false)?;
                fs::rename(&stage, &root)
            })();
            copied?;
        }
        let marker = root.join("migration.json");
        if !marker.exists() {
            return Err(invalid(
                "data 已存在但缺少迁移标记，为避免覆盖数据已停止启动",
            ));
        }
        let migration: Migration = serde_json::from_slice(&fs::read(&marker)?)?;
        if migration.version != 1 || migration.identifier != identifier {
            return Err(invalid("数据目录属于其他应用或版本，已停止启动"));
        }
        if !migration.complete {
            // Validate ALL remaining sources before deleting ANY. Restart after an
            // interrupted cleanup is safe: missing sources have already been removed.
            for (source, name) in [(roaming, "config"), (local, "webview")] {
                if source.exists() {
                    equal_tree(source, &root.join(name), false)?;
                }
            }
            for source in [roaming, local] {
                if source.exists() {
                    fs::remove_dir_all(source)?;
                }
            }
            write_marker(&root, identifier, true)?;
        }
        // Check write access on every launch rather than falling back to AppData.
        let probe = root.join(".write-check");
        File::create(&probe)?.sync_all()?;
        fs::remove_file(probe)?;
        Ok(Self { root, _lock: lock })
    }
}

#[tauri::command]
pub fn export_library(data: String, storage: State<'_, Storage>) -> Result<String, String> {
    if data.len() > 16 * 1024 * 1024 {
        return Err("书单超过 16 MiB 导出限制".into());
    }
    serde_json::from_str::<serde_json::Value>(&data).map_err(|_| "书单不是有效 JSON")?;
    let dir = storage.root.join("exports");
    fs::create_dir_all(&dir).map_err(|_| "无法创建导出目录")?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "系统时间无效")?
        .as_nanos();
    let path = dir.join(format!("folio-library-{stamp}.json"));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "无法创建导出文件")?;
    file.write_all(data.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|_| "无法保存书单")?;
    Ok(path.to_string_lossy().into_owned())
}

pub fn init(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let storage = Storage::prepare(
        &std::env::current_exe()?,
        &app.config().identifier,
        &app.path().app_data_dir()?,
        &app.path().app_local_data_dir()?,
    )?;
    let webview = storage.root.join("webview");
    app.manage(storage);
    app.manage(crate::translation::TranslationService::new(app)?);
    let config = app.config().app.windows.first().ok_or("缺少主窗口配置")?;
    tauri::WebviewWindowBuilder::from_config(app, config)?
        .data_directory(webview)
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!(
                "folio-storage-{}-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir_all(dir.join("app")).unwrap();
            Self(dir)
        }
        fn prepare(&self) -> io::Result<Storage> {
            Storage::prepare(
                &self.0.join("app/Folio.exe"),
                "com.folio.reader",
                &self.0.join("roaming/com.folio.reader"),
                &self.0.join("local/com.folio.reader"),
            )
        }
        fn seed(&self) {
            for part in [
                "roaming/com.folio.reader",
                "local/com.folio.reader/EBWebView/Default/Local Storage",
            ] {
                fs::create_dir_all(self.0.join(part)).unwrap();
            }
            fs::write(
                self.0.join("roaming/com.folio.reader/translation.json"),
                b"{\"test\":true}",
            )
            .unwrap();
            fs::write(
                self.0
                    .join("local/com.folio.reader/EBWebView/Default/Local Storage/test"),
                b"library-font-theme",
            )
            .unwrap();
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    #[test]
    fn migrates_verifies_deletes_and_does_not_reimport() {
        let f = Fixture::new();
        f.seed();
        let s = f.prepare().unwrap();
        assert_eq!(
            fs::read(s.root.join("config/translation.json")).unwrap(),
            b"{\"test\":true}"
        );
        assert_eq!(
            fs::read(s.root.join("webview/EBWebView/Default/Local Storage/test")).unwrap(),
            b"library-font-theme"
        );
        assert!(!f.0.join("roaming/com.folio.reader").exists());
        assert!(!f.0.join("local/com.folio.reader").exists());
        assert!(f.prepare().is_err());
        drop(s);
        f.seed();
        let s = f.prepare().unwrap();
        assert!(f.0.join("roaming/com.folio.reader").exists());
        drop(s);
    }
    #[test]
    fn fresh_launch_and_unknown_existing_data() {
        let f = Fixture::new();
        let s = f.prepare().unwrap();
        assert!(s.root.join("webview").is_dir());
        drop(s);
        assert!(f.prepare().is_ok());
        let f = Fixture::new();
        fs::create_dir(f.0.join("app/data")).unwrap();
        f.seed();
        assert!(f.prepare().is_err());
        assert!(
            f.0.join("roaming/com.folio.reader/translation.json")
                .exists()
        );
    }
    #[test]
    fn interrupted_cleanup_retries_but_changed_source_is_preserved() {
        let f = Fixture::new();
        f.seed();
        let stage = f.0.join("app/data");
        fs::create_dir(&stage).unwrap();
        copy_tree(&f.0.join("roaming/com.folio.reader"), &stage.join("config")).unwrap();
        copy_tree(&f.0.join("local/com.folio.reader"), &stage.join("webview")).unwrap();
        write_marker(&stage, "com.folio.reader", false).unwrap();
        fs::write(
            f.0.join("roaming/com.folio.reader/translation.json"),
            b"changed",
        )
        .unwrap();
        assert!(f.prepare().is_err());
        assert!(f.0.join("local/com.folio.reader").exists());
        fs::write(stage.join("config/translation.json"), b"changed").unwrap();
        let s = f.prepare().unwrap();
        drop(s);
        assert!(!f.0.join("roaming/com.folio.reader").exists());
    }
    #[cfg(windows)]
    #[test]
    fn open_legacy_file_stops_copy_and_keeps_source() {
        let f = Fixture::new();
        f.seed();
        let _open = File::open(f.0.join("roaming/com.folio.reader/translation.json")).unwrap();
        assert!(f.prepare().is_err());
        assert!(
            f.0.join("roaming/com.folio.reader/translation.json")
                .exists()
        );
        drop(_open);
        let s = f.prepare().unwrap();
        assert!(s.root.join("config/translation.json").exists());
        assert!(!f.0.join("roaming/com.folio.reader").exists());
    }
}
