use epub::doc::EpubDoc;
use percent_encoding::percent_decode_str;
use std::io::{Cursor, Read};
use xml::reader::{ParserConfig, XmlEvent};
use zip::ZipArchive;

type Archive<'a> = ZipArchive<Cursor<&'a [u8]>>;

// Check the same bytes that will be sent to the WebView. A valid manifest
// only tells us which chapters should exist, not whether they can be read.
pub fn validate(bytes: &[u8]) -> Result<EpubDoc<Cursor<&[u8]>>, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| "EPUB 压缩包损坏或下载不完整，请重新获取文件。")?;
    let doc = EpubDoc::from_reader(Cursor::new(bytes))
        .map_err(|e| format!("无法解析 EPUB：书籍结构损坏或不受支持（{e}）"))?;
    if doc.spine.is_empty() {
        return Err("EPUB 缺少阅读顺序，没有可打开的正文。".into());
    }
    let mut remaining = 256 * 1024 * 1024u64;
    for (index, item) in doc.spine.iter().enumerate() {
        let resource = doc
            .resources
            .get(&item.idref)
            .ok_or_else(|| format!("EPUB 第 {} 个阅读条目缺少资源声明。", index + 1))?;
        let path = resource.path.to_string_lossy().replace('\\', "/");
        let name = normalize(&path).ok_or("EPUB 正文路径无效。")?;
        check_chapter(&mut archive, &name, &mut remaining).map_err(|reason| {
            format!(
                "EPUB 第 {} 个阅读条目{reason}。请检查文件或重新下载。",
                index + 1
            )
        })?;
    }
    Ok(doc)
}

fn normalize(path: &str) -> Option<String> {
    let decoded = percent_decode_str(path).decode_utf8().ok()?;
    let mut parts = Vec::new();
    for part in decoded.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

fn check_chapter(
    archive: &mut Archive<'_>,
    name: &str,
    remaining: &mut u64,
) -> Result<(), &'static str> {
    let index = archive.index_for_name(name).ok_or("引用的正文文件缺失")?;
    let entry = archive
        .by_index(index)
        .map_err(|_| "无法解压，可能已加密或损坏")?;
    let size = entry.size();
    if size > *remaining || size > 32 * 1024 * 1024 {
        return Err("解压后超过阅读容量限制");
    }
    *remaining -= size;
    let mut body = Vec::new();
    entry
        .take(size + 1)
        .read_to_end(&mut body)
        .map_err(|_| "解压或完整性校验失败")?;
    if body.len() as u64 != size {
        return Err("数据被截断");
    }
    let text = std::str::from_utf8(&body)
        .map_err(|_| "编码不受支持、已加密或损坏")?
        .trim_start_matches('\u{feff}');
    if text.trim().is_empty() {
        return Err("正文文件为空");
    }
    if text.contains('\0') || !text.trim_start().starts_with('<') {
        return Err("不是可识别的正文文档");
    }
    let extension = name
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let content = match extension.as_str() {
        "html" | "htm" => html_content(text),
        "xhtml" | "xml" => xhtml_content(text)?,
        _ => return Err("使用了当前不支持的正文格式"),
    };
    if content.text
        || content
            .images
            .iter()
            .any(|src| local_image(archive, name, src))
    {
        Ok(())
    } else {
        Err("没有可阅读的文字或图片")
    }
}

#[derive(Default)]
struct Content {
    text: bool,
    images: Vec<String>,
}

fn has_text(text: &str) -> bool {
    text.chars()
        .any(|c| !c.is_whitespace() && !matches!(c, '\u{200b}' | '\u{feff}' | '\u{ad}'))
}

fn local_image(archive: &Archive<'_>, name: &str, src: &str) -> bool {
    let src = src.trim();
    if src.starts_with("data:image/") {
        return src
            .split_once(',')
            .is_some_and(|(_, data)| !data.is_empty());
    }
    let path = src.split(['#', '?']).next().unwrap_or_default();
    if path.is_empty() || path.contains(':') || path.starts_with("//") {
        return false;
    }
    let dir = if path.starts_with('/') {
        ""
    } else {
        name.rsplit_once('/').map_or("", |(dir, _)| dir)
    };
    normalize(&format!("{dir}/{path}")).is_some_and(|p| archive.index_for_name(&p).is_some())
}

// epub.js uses the HTML parser for .html files, which permits unclosed void
// tags such as <br>. Applying XML rules here would reject valid older books.
fn html_content(text: &str) -> Content {
    let doc = dom_query::Document::from(text);
    doc.select("script,style,template,iframe,object,form,[hidden]")
        .remove();
    let body = doc.select("body");
    let readable = has_text(&body.text()) || body.select("svg path, svg rect, svg circle").exists();
    let images = body
        .select("img, image")
        .iter()
        .filter_map(|node| {
            node.attr("src")
                .or_else(|| node.attr("href"))
                .map(|s| s.to_string())
        })
        .collect();
    Content {
        text: readable,
        images,
    }
}

fn xhtml_content(text: &str) -> Result<Content, &'static str> {
    let mut content = Content::default();
    let mut depth = 0;
    let mut body = false;
    let mut inside = false;
    let mut skip = None;
    let parser = ParserConfig::new()
        .allow_multiple_root_elements(false)
        .add_entity("nbsp", "\u{a0}")
        .create_reader(text.as_bytes());
    for event in parser {
        match event.map_err(|_| "的 XHTML 正文格式损坏")? {
            XmlEvent::StartElement {
                name, attributes, ..
            } => {
                depth += 1;
                let tag = name.local_name.as_str();
                if depth == 1 && tag != "html" {
                    return Err("缺少 HTML 根元素");
                }
                if depth == 2 && tag == "body" {
                    body = true;
                    inside = true;
                }
                if !inside || skip.is_some() {
                    continue;
                }
                if matches!(
                    tag,
                    "script" | "style" | "template" | "iframe" | "object" | "form"
                ) || attributes.iter().any(|a| a.name.local_name == "hidden")
                {
                    skip = Some(depth);
                } else if matches!(tag, "img" | "image") {
                    if let Some(src) = attributes
                        .into_iter()
                        .find(|a| matches!(a.name.local_name.as_str(), "src" | "href"))
                    {
                        content.images.push(src.value);
                    }
                } else if matches!(
                    tag,
                    "path"
                        | "rect"
                        | "circle"
                        | "ellipse"
                        | "polygon"
                        | "polyline"
                        | "line"
                        | "use"
                ) {
                    content.text = true;
                }
            }
            XmlEvent::EndElement { .. } => {
                if skip == Some(depth) {
                    skip = None;
                }
                if depth == 2 {
                    inside = false;
                }
                depth -= 1;
            }
            XmlEvent::Characters(s) | XmlEvent::CData(s) if inside && skip.is_none() => {
                content.text |= has_text(&s)
            }
            _ => {}
        }
    }
    if !body {
        return Err("缺少正文区域");
    }
    Ok(content)
}
