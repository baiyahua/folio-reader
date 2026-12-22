mod epub_validation;
use serde::Serialize;
use std::path::Path;
use tauri_plugin_dialog::DialogExt;
mod storage;
mod translation;
mod update;

#[derive(Serialize)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    platform: &'static str,
}

#[derive(Serialize)]
struct ReadingOrderItem {
    index: usize,
    id: String,
    path: String,
    linear: bool,
}

#[derive(Serialize)]
struct BookCover {
    bytes: Vec<u8>,
    mime: String,
}

#[derive(Serialize)]
struct BookMetadata {
    title: String,
    authors: Vec<String>,
    language: Option<String>,
    spine_items: usize,
    reading_order: Vec<ReadingOrderItem>,
    cover: Option<BookCover>,
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        name: "我的阅读器",
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
    }
}

#[tauri::command]
fn validate_book_title(title: String) -> Result<String, String> {
    let title = title.trim();

    if title.is_empty() {
        return Err("书名不能为空".to_string());
    }

    Ok(format!("准备阅读：《{}》", title))
}

fn parse_book_metadata(path: String) -> Result<BookMetadata, String> {
    let file_path = Path::new(&path);

    let bytes = read_file(file_path)?;
    let mut doc = epub_validation::validate(&bytes)?;

    let title = doc
        .get_title()
        .map(|title| title.trim().to_string())
        .filter(|title| !title.is_empty())
        .unwrap_or_else(|| {
            file_path
                .file_stem()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "未命名书籍".to_string())
        });

    let authors = doc
        .metadata
        .iter()
        .filter(|item| item.property == "creator")
        .map(|item| item.value.trim().to_string())
        .filter(|author| !author.is_empty())
        .collect();

    let language = doc
        .mdata("language")
        .map(|item| item.value.trim().to_string())
        .filter(|language| !language.is_empty());

    let mut reading_order = Vec::new();

    for (index, item) in doc.spine.iter().enumerate() {
        let resource = doc
            .resources
            .get(&item.idref)
            .ok_or_else(|| format!("阅读顺序引用了不存在的资源：{}", item.idref))?;

        reading_order.push(ReadingOrderItem {
            index,
            id: item.idref.clone(),
            path: resource.path.to_string_lossy().into_owned(),
            linear: item.linear,
        });
    }

    // Keep IPC and local cover storage bounded; SVG is not rendered as a cover.
    let cover = doc.get_cover().and_then(|(bytes, mime)| {
        if bytes.len() <= 1024 * 1024
            && matches!(
                mime.as_str(),
                "image/jpeg" | "image/png" | "image/webp" | "image/gif"
            )
        {
            Some(BookCover { bytes, mime })
        } else {
            None
        }
    });

    Ok(BookMetadata {
        title,
        authors,
        language,
        spine_items: doc.spine.len(),
        reading_order,
        cover,
    })
}

#[tauri::command]
async fn read_book_metadata(path: String) -> Result<BookMetadata, String> {
    tauri::async_runtime::spawn_blocking(move || parse_book_metadata(path))
        .await
        .map_err(|error| format!("读取任务失败：{}", error))?
}

fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
    {
        return Err("请选择 EPUB 文件".to_string());
    }
    let file = std::fs::File::open(path).map_err(|error| format!("无法打开电子书：{error}"))?;
    const MAX_BYTES: u64 = 128 * 1024 * 1024;
    let metadata = file
        .metadata()
        .map_err(|error| format!("无法读取文件信息：{error}"))?;
    if !metadata.is_file() || metadata.len() > MAX_BYTES {
        return Err("请选择不超过 128 MiB 的 EPUB 文件".to_string());
    }
    // Also bound the read if another process changes the file after metadata().
    use std::io::Read;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("读取电子书失败：{error}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("电子书超过 128 MiB 读取限制".to_string());
    }
    if !bytes.starts_with(b"PK\x03\x04") {
        return Err("文件不是可识别的 EPUB 压缩包".to_string());
    }
    Ok(bytes)
}

fn read_epub_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let bytes = read_file(path)?;
    epub_validation::validate(&bytes)?;
    Ok(bytes)
}

#[tauri::command]
async fn read_epub_file(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || read_epub_bytes(Path::new(&path)))
        .await
        .map_err(|error| format!("文件读取任务失败：{error}"))??;
    // Return raw binary, avoiding a large JSON number array over IPC.
    Ok(tauri::ipc::Response::new(bytes))
}

pub fn run() {
    if update::worker() {
        return;
    }
    tauri::Builder::default()
        .manage(update::Updater::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Err(error) = storage::init(app) {
                app.dialog().message(format!("无法准备 Folio 数据目录。\n{error}\n\n请关闭旧版 Folio 后重试，并确认应用所在目录可写。"))
                    .title("Folio 启动失败")
                    .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                    .blocking_show();
                return Err(error);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            update::install::startup,
            update::check_update,
            update::download_update,
            update::cancel_update,
            update::install_update,
            validate_book_title,
            read_book_metadata,
            read_epub_file,
            storage::export_library,
            translation::get_translation_settings,
            translation::open_translation_key_page,
            translation::set_translation_enabled,
            translation::list_translation_models,
            translation::add_translation_profile,
            translation::select_translation_profile,
            translation::translate_text,
            translation::cancel_translation
        ])
        .run(tauri::generate_context!())
        .expect("无法启动 Folio 桌面应用");
}

#[cfg(test)]
mod tests {
    use super::{parse_book_metadata, read_epub_bytes};
    use std::io::{Cursor, Write};

    // Keep a valid OPF, cover and first chapter. Only the second resource changes.
    fn replace_chapter(content: Option<&str>) -> Vec<u8> {
        let source = include_bytes!("../../tests/fixtures/folio-test.epub");
        let mut archive = zip::ZipArchive::new(Cursor::new(source)).unwrap();
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).unwrap();
            let name = entry.name().unwrap().into_owned();
            let chapter = name == "OEBPS/chapter02.xhtml";
            if chapter && content.is_none() {
                continue;
            }
            out.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            if chapter {
                out.write_all(content.unwrap().as_bytes()).unwrap();
            } else {
                std::io::copy(&mut entry, &mut out).unwrap();
            }
        }
        out.finish().unwrap().into_inner()
    }

    #[test]
    fn damaged_chapters_fail_import_and_reopen() {
        let path = std::env::temp_dir().join(format!("folio-broken-{}.epub", std::process::id()));
        for content in [
            None,
            Some(""),
            Some("<html><body><p>truncated"),
            Some("<html><head><title>Title</title></head><body>  </body></html>"),
            Some(
                "<html><body><script>alert(1)</script><p hidden='hidden'>hidden</p></body></html>",
            ),
            Some("<html><body><img src='missing.png'/></body></html>"),
        ] {
            std::fs::File::create_new(&path)
                .unwrap()
                .write_all(&replace_chapter(content))
                .unwrap();
            let import = parse_book_metadata(path.to_string_lossy().into_owned());
            let reopen = read_epub_bytes(&path);
            std::fs::remove_file(&path).unwrap();
            let reason = import.err().expect("damaged chapter must fail import");
            assert!(reason.contains("第 2 个阅读条目"), "{reason}");
            assert_eq!(reopen.unwrap_err(), reason);
        }
    }

    #[test]
    fn image_only_and_unicode_chapters_are_readable() {
        for body in [
            "<img src='cover.png'/>",
            "<p>价格与价值 📚</p>",
            "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0h1'/></svg>",
        ] {
            let bytes = replace_chapter(Some(&format!("<html><body>{body}</body></html>")));
            crate::epub_validation::validate(&bytes).unwrap();
        }
    }

    #[test]
    fn reads_fixture_metadata_cover_and_reading_order() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/fixtures/folio-test.epub");
        let book = parse_book_metadata(path.to_string_lossy().into_owned())
            .unwrap_or_else(|error| panic!("fixture failed: {error}"));
        assert_eq!(book.title, "Folio Test Book");
        assert_eq!(book.authors, ["Folio"]);
        assert_eq!(book.spine_items, 2);
        assert_eq!(book.reading_order[1].id, "chapter2");
        let cover = book.cover.expect("fixture cover must be present");
        assert_eq!(cover.mime, "image/png");
        assert!(cover.bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
    }

    #[test]
    fn rejects_non_epub_and_missing_files() {
        assert!(parse_book_metadata("not-a-book.pdf".into()).is_err());
        assert!(parse_book_metadata("missing-book.epub".into()).is_err());
    }

    #[test]
    fn reads_real_epub_bytes_and_rejects_invalid_paths() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/fixtures/folio-test.epub");
        let bytes = read_epub_bytes(&path).expect("fixture bytes");
        assert!(bytes.starts_with(b"PK\x03\x04"));
        assert!(bytes.len() > 100);
        assert!(read_epub_bytes(std::path::Path::new("bad.pdf")).is_err());
        assert!(read_epub_bytes(std::path::Path::new("missing.epub")).is_err());
    }
}
