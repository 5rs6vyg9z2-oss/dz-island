use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{sync::{Mutex, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter};
use std::path::{Path, PathBuf};
use tokio::io::AsyncWriteExt;

use crate::update_policy::{version, valid_package, REPO, MAX_PACKAGE};
static STATE: Mutex<Option<(Instant, UpdateCheckResult, Option<Asset>)>> = Mutex::new(None);
static INSTALLING: AtomicBool = AtomicBool::new(false);
static CHECK_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static CHECK_RETRY: Mutex<Option<crate::update_retry::RetrySchedule>> = Mutex::new(None);
const RETRY_DELAY: Duration = Duration::from_secs(3600);

#[derive(Serialize, Deserialize)]
struct Attempt {
    release: String,
    time: u64,
}

fn unix_seconds() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs()
}

fn attempt_path() -> std::io::Result<PathBuf> {
    Ok(crate::utils::portable_data_dir()?.join("update-attempt.json"))
}

fn recently_attempted(release: &str) -> bool {
    attempt_path().ok().and_then(|path| std::fs::read(path).ok())
        .and_then(|data| serde_json::from_slice::<Attempt>(&data).ok())
        .is_some_and(|attempt| attempt.release == release
            && unix_seconds().saturating_sub(attempt.time) < RETRY_DELAY.as_secs())
}

fn discard_stale_downloads() {
    use std::os::windows::fs::MetadataExt;

    let Ok(data) = crate::utils::portable_data_dir() else { return };
    let Some(root) = data.parent() else { return };
    let updates = data.join("updates");
    let Ok(metadata) = std::fs::symlink_metadata(&updates) else { return };
    if metadata.file_attributes() & 0x400 != 0 { return; }
    let Ok(entries) = std::fs::read_dir(updates) else { return };

    for entry in entries.flatten() {
        if !entry.file_name().to_str().is_some_and(|name| name.parse::<u128>().is_ok()) {
            continue;
        }
        let path = entry.path();
        let Ok(metadata) = std::fs::symlink_metadata(&path) else { continue };
        if !metadata.is_dir() || metadata.file_attributes() & 0x400 != 0
            || !metadata.modified().ok().and_then(|time| time.elapsed().ok())
                .is_some_and(|age| age >= Duration::from_secs(86400))
        {
            continue;
        }
        let plan_path = path.join("plan.json");
        if !std::fs::metadata(&plan_path).is_ok_and(|metadata| metadata.len() < 8192) {
            continue;
        }
        let plan = std::fs::read(plan_path).ok().and_then(|bytes| {
            serde_json::from_slice::<serde_json::Value>(&bytes).ok()
        });
        if !plan.as_ref().and_then(|plan| plan["root"].as_str())
            .is_some_and(|planned_root| Path::new(planned_root) == root)
        {
            continue;
        }

        let _ = std::fs::remove_file(path.join("package.zip"));
        let _ = std::fs::remove_dir_all(path.join("unpack"));
    }
}

struct Staging {
    path: PathBuf,
    handed_off: bool,
}

impl Drop for Staging {
    fn drop(&mut self) {
        if !self.handed_off {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }
}

#[tauri::command]
pub fn frontend_ready(window: tauri::Window) {
    if window.label() == "main" {
        crate::diagnostics::log("frontend: primary island ready");
        confirm_startup();
    }
}

pub fn confirm_startup() {
    let Some(ready) = std::env::var_os("DZ_ISLAND_UPDATE_READY_FILE").map(PathBuf::from) else { return };
    let Ok(data) = crate::utils::portable_data_dir() else { return };
    let updates = data.join("updates");
    if ready.file_name().is_some_and(|name| name == "app-started.flag")
        && ready.parent().and_then(Path::parent) == Some(updates.as_path())
        && ready.with_file_name("ready.flag").is_file()
    {
        let _ = std::fs::OpenOptions::new().write(true).create_new(true).open(ready);
    }
}
#[derive(Serialize, Clone, Default)]
pub struct UpdateCheckResult { available: bool, version: Option<String>, date: Option<String>, body: Option<String> }
#[derive(Deserialize)]
struct Release { tag_name: String, draft: bool, prerelease: bool, published_at: Option<String>, body: Option<String>, assets: Vec<Asset> }
#[derive(Deserialize, Clone)]
struct Asset { name: String, browser_download_url: String, digest: Option<String>, size: usize }

fn valid_asset(asset: &Asset) -> bool {
    valid_package(&asset.name, &asset.browser_download_url, asset.digest.as_deref(), asset.size)
}
fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().user_agent(concat!("DZ-Island/", env!("CARGO_PKG_VERSION")))
        .https_only(true).connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let host = attempt.url().host_str().unwrap_or_default();
            if attempt.previous().len() < 5 && attempt.url().scheme() == "https"
                && matches!(host, "github.com" | "api.github.com" | "release-assets.githubusercontent.com" | "objects.githubusercontent.com") {
                attempt.follow()
            } else { attempt.error("Untrusted update redirect") }
        })).build().map_err(|e| e.to_string())
}
async fn bounded_body(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    if response.content_length().is_some_and(|n| n > limit as u64) { return Err("Update response is too large".into()); }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > limit { return Err("Update response is too large".into()); }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
#[tauri::command]
pub fn get_update_state() -> UpdateCheckResult {
    STATE.lock().ok().and_then(|s| s.as_ref().map(|(_, r, _)| r.clone())).unwrap_or_default()
}
#[tauri::command]
pub async fn check_for_updates(app: AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    let _check = CHECK_LOCK.lock().await;
    // Manual checks must also respect GitHub's rate-limit deadline.
    if let Some(wait) = CHECK_RETRY.lock().ok().and_then(|retry| retry.as_ref().and_then(|retry| retry.remaining())) {
        return Err(format!("Nova consulta de atualização disponível em {} segundos.", wait.as_secs().saturating_add(1)));
    }
    let result = fetch_update(app, force).await;
    if let Ok(mut retry) = CHECK_RETRY.lock() {
        let retry = retry.get_or_insert_with(Default::default);
        if result.is_ok() { retry.succeeded(); }
        else if retry.remaining().is_none() { retry.failed(None, None, unix_seconds()); }
    }
    result
}

async fn fetch_update(app: AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    if !force {
        if let Some(result) = STATE.lock().ok().and_then(|s| s.as_ref().filter(|(at, _, _)| at.elapsed() < Duration::from_secs(3600)).map(|(_, r, _)| r.clone())) { return Ok(result); }
    }
    let response = client()?.get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .header("Accept", "application/vnd.github+json").send().await.map_err(|e| e.to_string())?;
    let (result, asset) = if response.status() == reqwest::StatusCode::NOT_FOUND {
        (UpdateCheckResult::default(), None)
    } else {
        if !response.status().is_success() {
            let retry_after = response.headers().get("retry-after").and_then(|value| value.to_str().ok()).and_then(|value| value.parse::<u64>().ok());
            let reset = (response.headers().get("x-ratelimit-remaining").and_then(|value| value.to_str().ok()) == Some("0"))
                .then(|| response.headers().get("x-ratelimit-reset").and_then(|value| value.to_str().ok()).and_then(|value| value.parse::<u64>().ok())).flatten();
            if let Ok(mut retry) = CHECK_RETRY.lock() {
                retry.get_or_insert_with(Default::default).failed(retry_after, reset, unix_seconds());
            }
        }
        let response = response.error_for_status().map_err(|e| e.to_string())?;
        let release: Release = serde_json::from_slice(&bounded_body(response, 2 * 1024 * 1024).await?).map_err(|e| e.to_string())?;
        let candidate = version(&release.tag_name);
        let newer = !release.draft && !release.prerelease && candidate.zip(version(env!("CARGO_PKG_VERSION"))).is_some_and(|(a,b)| a > b);
        let installed = std::env::current_exe().map_err(|error| error.to_string())?;
        let asset_name = if installed.file_name().and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("dz-island.exe"))
        {
            crate::update_policy::ASSET
        } else {
            crate::update_policy::LEGACY_ASSET
        };
        let asset = release.assets.into_iter().find(|asset| asset.name == asset_name && valid_asset(asset))
            .filter(|_| newer);
        (UpdateCheckResult { available: asset.is_some(), version: candidate.map(|v| format!("{}.{}.{}", v[0],v[1],v[2])), date: release.published_at, body: release.body }, asset)
    };
    *STATE.lock().map_err(|_| "Update state unavailable")? = Some((Instant::now(), result.clone(), asset));
    let _ = app.emit("update-available", &result);
    Ok(result)
}
fn pending_question() -> bool { crate::agent_api::has_pending_question() }
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if pending_question() { return Err("Responda à pergunta da ilha antes de atualizar.".into()); }
    if INSTALLING.swap(true, Ordering::SeqCst) { return Err("Update already running".into()); }
    let result = install_inner(&app).await;
    if result.is_err() {
        INSTALLING.store(false, Ordering::SeqCst);
        let _ = app.emit("auto-update-status", serde_json::json!({"status":"error"}));
    }
    result
}
async fn download_package(asset: &Asset, path: &Path, expected_digest: &str) -> Result<(), String> {
    let mut response = client()?.get(&asset.browser_download_url).send().await
        .map_err(|error| error.to_string())?.error_for_status().map_err(|error| error.to_string())?;
    if response.content_length().is_some_and(|length| length != asset.size as u64) {
        return Err("Unexpected update package length".into());
    }
    let mut file = tokio::fs::OpenOptions::new().write(true).create_new(true).open(path)
        .await.map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut size = 0;
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        size += chunk.len();
        if size > asset.size { return Err("Update package exceeds the declared size".into()); }
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|error| error.to_string())?;
    }
    file.flush().await.map_err(|error| error.to_string())?;
    let digest = format!("{:x}", hasher.finalize());
    if size != asset.size || !expected_digest.eq_ignore_ascii_case(&digest) {
        return Err("Falha na verificação SHA-256 do pacote do GitHub.".into());
    }
    Ok(())
}

async fn install_inner(app: &AppHandle) -> Result<(), String> {
    let (release, asset) = STATE.lock().ok().and_then(|s| s.as_ref().and_then(|(_,r,a)| a.clone().map(|a|(r.clone(),a)))).ok_or("Nenhuma atualização válida disponível.")?;
    if !valid_asset(&asset) { return Err("Invalid release package".into()); }
    let attempt = Attempt { release: release.version.clone().ok_or("Missing release version")?, time: unix_seconds() };
    let attempt_data = serde_json::to_vec(&attempt).map_err(|e| e.to_string())?;
    std::fs::write(attempt_path().map_err(|e| e.to_string())?, attempt_data).map_err(|e| e.to_string())?;
    let exe = std::env::current_exe().map_err(|e|e.to_string())?;
    let root = exe.parent().ok_or("Missing install directory")?;
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
    let updates = crate::utils::portable_data_dir().map_err(|e| e.to_string())?.join("updates");
    std::fs::create_dir_all(&updates).map_err(|e| e.to_string())?;
    let path = updates.join(nonce.to_string());
    std::fs::create_dir(&path).map_err(|e| e.to_string())?;
    let mut staging = Staging { path, handed_off: false };
    let stage = &staging.path;
    let package_digest = asset.digest.as_deref().and_then(|digest| digest.strip_prefix("sha256:"))
        .ok_or("Missing update digest")?.to_ascii_lowercase();
    std::fs::write(stage.join("plan.json"), serde_json::json!({
        "root": root, "parent": std::process::id(), "version": release.version, "digest": package_digest
    }).to_string()).map_err(|e| e.to_string())?;
    let _ = app.emit("auto-update-status", serde_json::json!({"status":"downloading"}));
    download_package(&asset, &stage.join("package.zip"), &package_digest).await?;
    if pending_question() { return Err("Atualização adiada: há uma pergunta aguardando resposta.".into()); }
    std::fs::copy(root.join("DZUpdater.exe"), stage.join("DZUpdater.exe")).map_err(|e|e.to_string())?;
    use std::os::windows::process::CommandExt;
    let mut helper = std::process::Command::new(stage.join("DZUpdater.exe"))
        .arg(stage.join("plan.json")).creation_flags(0x08000000).spawn().map_err(|e|e.to_string())?;
    let started=Instant::now();
    loop {
        if stage.join("ready.flag").is_file() { break; }
        if let Some(status)=helper.try_wait().map_err(|e|e.to_string())? {
            let error=std::fs::read_to_string(stage.join("error.txt")).unwrap_or_else(|_|format!("Installer exited: {status}"));
            return Err(error);
        }
        if started.elapsed()>Duration::from_secs(45) { let _=helper.kill(); let _=helper.wait(); return Err("Installer readiness timeout".into()); }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    if pending_question() { let _=helper.kill(); let _=helper.wait(); return Err("Update deferred for a pending question".into()); }
    staging.handed_off = true;
    let _ = app.emit("auto-update-status", serde_json::json!({"status":"installing"}));
    crate::commands::restore_taskbar_and_exit(app);
    Ok(())
}
pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) { return; }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        tauri::async_runtime::spawn_blocking(discard_stale_downloads);
        loop {
            match check_for_updates(app.clone(), false).await {
                Ok(result) if result.available && !pending_question()
                    && result.version.as_deref().is_some_and(|release| !recently_attempted(release)) => {
                    if let Err(error) = install_update(app.clone()).await { crate::diagnostics::log(&format!("updater: {error}")); }
                }
                Err(error) => crate::diagnostics::log(&format!("updater check: {error}")),
                _ => {}
            }
            let wait = CHECK_RETRY.lock().ok().and_then(|retry| retry.as_ref().and_then(|retry| retry.remaining()))
                .unwrap_or(Duration::from_secs(60));
            tokio::time::sleep(wait).await;
        }
    });
}
