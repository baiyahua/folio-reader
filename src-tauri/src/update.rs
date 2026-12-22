pub(crate) mod install;

use aws_lc_rs::signature::{ED25519, UnparsedPublicKey};
use reqwest::Client;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{sync::Mutex, time::Duration};
use tauri::{State, ipc::Channel};
use tokio::sync::oneshot;

const CURRENT: &str = env!("CARGO_PKG_VERSION");
const REPO: &str = "baiyahua/folio-reader";
const LIMIT: usize = 96 * 1024 * 1024;
const INVALID: &str = "更新包校验失败，已停止安装。请重新下载。";

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: usize,
}
#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
    assets: Vec<Asset>,
}
#[derive(Serialize, Clone)]
pub struct Offer {
    version: String,
    notes: String,
    size: usize,
}

fn filename(version: &str) -> String {
    format!("Folio-v{version}-windows-x64.zip")
}

fn choose(releases: Vec<Release>, current: &Version) -> Option<Offer> {
    let preview = !current.pre.is_empty()
        || releases
            .iter()
            .any(|r| !r.draft && r.prerelease && r.tag_name == format!("v{current}"));
    releases
        .into_iter()
        .filter_map(|release| {
            let version = Version::parse(release.tag_name.strip_prefix('v')?).ok()?;
            if release.draft
                || (!preview && (release.prerelease || !version.pre.is_empty()))
                || !version.cmp_precedence(current).is_gt()
                || !version.build.is_empty()
            {
                return None;
            }
            let name = filename(&version.to_string());
            let size = release.assets.iter().find(|a| a.name == name)?.size;
            if !(1..=LIMIT).contains(&size)
                || !release
                    .assets
                    .iter()
                    .any(|a| a.name == format!("{name}.sig") && a.size == 64)
            {
                return None;
            }
            Some((version, size, release.body.unwrap_or_default()))
        })
        .max_by(|a, b| a.0.cmp_precedence(&b.0))
        .map(|(v, size, notes)| Offer {
            version: v.to_string(),
            size,
            notes: notes.chars().take(3000).collect(),
        })
}

fn verify(version: &str, bytes: &[u8], sig: &[u8]) -> Result<(), String> {
    let public = include_str!("../update-public.hex").trim();
    let mut key = [0; 32];
    if public.len() != 64 || !public.is_ascii() {
        return Err(INVALID.into());
    }
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&public[i * 2..i * 2 + 2], 16).map_err(|_| INVALID)?;
    }
    let mut payload = format!("{}\n", filename(version)).into_bytes();
    payload.extend_from_slice(bytes);
    UnparsedPublicKey::new(&ED25519, key)
        .verify(&payload, sig)
        .map_err(|_| INVALID.into())
}

fn client() -> Result<Client, String> {
    Client::builder()
        .https_only(true)
        .user_agent(concat!("Folio/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|_| "无法初始化更新服务".into())
}

async fn fetch(
    request: reqwest::RequestBuilder,
    limit: usize,
    progress: Option<&Channel<u8>>,
) -> Result<Vec<u8>, String> {
    let network = "下载失败，请检查网络后重试。";
    let mut response = request
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| network)?;
    let mut data = Vec::new();
    let mut last = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| network)? {
        if chunk.len() > limit - data.len() {
            return Err(INVALID.into());
        }
        data.extend_from_slice(&chunk);
        let pct = (data.len() * 99 / limit) as u8;
        if let Some(channel) = progress
            && pct > last
        {
            let _ = channel.send(pct);
            last = pct;
        }
    }
    Ok(data)
}

#[derive(Default)]
pub struct Updater {
    pending: Mutex<Pending>,
}
#[derive(Default)]
struct Pending {
    generation: u64,
    offer: Option<Offer>,
    cancel: Option<oneshot::Sender<()>>,
    package: Option<(Vec<u8>, Vec<u8>)>,
    installing: bool,
}

impl Updater {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Pending>, String> {
        self.pending.lock().map_err(|_| "升级服务不可用".into())
    }
}

#[tauri::command]
pub async fn check_update(state: State<'_, Updater>) -> Result<Option<Offer>, String> {
    if !cfg!(all(target_os = "windows", target_arch = "x86_64")) || !install::portable() {
        return Ok(None);
    }
    let request = client()?
        .get(format!(
            "https://api.github.com/repos/{REPO}/releases?per_page=100"
        ))
        .timeout(Duration::from_secs(15));
    let body = fetch(request, 4 * 1024 * 1024, None).await?;
    let releases = serde_json::from_slice(&body).map_err(|_| "无法读取版本信息")?;
    let offer = choose(
        releases,
        &Version::parse(CURRENT).map_err(|_| "当前版本无效")?,
    );
    let mut pending = state.lock()?;
    if pending.cancel.is_none() && pending.package.is_none() && !pending.installing {
        pending.offer = offer;
    }
    Ok(pending.offer.clone())
}

async fn download(offer: &Offer, progress: Channel<u8>) -> Result<(Vec<u8>, Vec<u8>), String> {
    let client = client()?;
    let url = format!(
        "https://github.com/{REPO}/releases/download/v{}/{}",
        offer.version,
        filename(&offer.version)
    );
    let sig = fetch(client.get(format!("{url}.sig")), 64, None).await?;
    let bytes = fetch(client.get(url), offer.size, Some(&progress)).await?;
    if bytes.len() != offer.size {
        return Err(INVALID.into());
    }
    verify(&offer.version, &bytes, &sig)?;
    Ok((bytes, sig))
}

#[tauri::command]
pub async fn download_update(
    state: State<'_, Updater>,
    version: String,
    progress: Channel<u8>,
) -> Result<(), String> {
    let (tx, rx) = oneshot::channel();
    let (offer, generation) = {
        let mut p = state.lock()?;
        if p.cancel.is_some() || p.installing || p.package.is_some() {
            return Err("升级任务正在进行".into());
        }
        let offer = p
            .offer
            .clone()
            .filter(|o| o.version == version)
            .ok_or("请重新检查版本")?;
        p.cancel = Some(tx);
        p.generation += 1;
        (offer, p.generation)
    };
    let result = tokio::select! {
        _=rx=>Err("已取消下载".into()),
        result=download(&offer,progress)=>result,
    };
    let mut p = state.lock()?;
    if generation != p.generation || p.cancel.take().is_none() {
        return Err("已取消下载".into());
    }
    p.package = Some(result?);
    Ok(())
}

#[tauri::command]
pub fn cancel_update(state: State<'_, Updater>) -> Result<(), String> {
    let mut p = state.lock()?;
    if !p.installing {
        if let Some(tx) = p.cancel.take() {
            let _ = tx.send(());
        }
        p.package = None;
    }
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    state: State<'_, Updater>,
) -> Result<(), String> {
    let (version, (bytes, sig)) = {
        let mut p = state.lock()?;
        let version = p.offer.as_ref().ok_or("未找到版本")?.version.clone();
        let package = p.package.take().ok_or("请重新下载更新包")?;
        p.installing = true;
        (version, package)
    };
    let result =
        tauri::async_runtime::spawn_blocking(move || install::prepare(&version, &bytes, &sig))
            .await
            .map_err(|_| "无法启动升级进程")
            .and_then(|r| r.map_err(|_| "无法准备升级，请检查目录写入权限和磁盘空间。"));
    if let Err(error) = result {
        state.lock()?.installing = false;
        return Err(error.into());
    }
    app.exit(0);
    Ok(())
}

pub use install::worker;

#[cfg(test)]
mod tests {
    use super::*;
    fn release(v: &str, preview: bool) -> Release {
        let name = filename(v);
        Release {
            tag_name: format!("v{v}"),
            draft: false,
            prerelease: preview,
            body: None,
            assets: vec![
                Asset {
                    name: format!("{name}.sig"),
                    size: 64,
                },
                Asset { name, size: 100 },
            ],
        }
    }
    #[test]
    fn stable_skips_drafts_previews_unsigned_and_downgrades() {
        let current = Version::new(0, 2, 0);
        let mut draft = release("1.0.0", false);
        draft.draft = true;
        let mut unsigned = release("0.8.0", false);
        unsigned.assets.remove(0);
        assert!(
            choose(
                vec![
                    draft,
                    unsigned,
                    release("0.2.0", false),
                    release("0.1.0", false),
                    release("0.4.0", true),
                    release("0.5.0-beta.1", false)
                ],
                &current
            )
            .is_none()
        );
        assert_eq!(
            choose(
                vec![release("0.3.0", false), release("0.10.0", false)],
                &current
            )
            .unwrap()
            .version,
            "0.10.0"
        );
        assert_eq!(
            choose(
                vec![release("0.2.0", true), release("0.3.0", true)],
                &current
            )
            .unwrap()
            .version,
            "0.3.0"
        );
    }
    #[test]
    fn rejects_forged_package() {
        assert!(verify("0.3.0", b"archive", &[1; 64]).is_err());
    }
}
