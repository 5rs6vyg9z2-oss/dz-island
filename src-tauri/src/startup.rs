use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;
use windows::Win32::System::Threading::{
    GetCurrentProcess, SetPriorityClass, ABOVE_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
    PROCESS_CREATION_FLAGS,
};

const TASK_NAME: &str = "DZ Island";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const BOOST_LIMIT: Duration = Duration::from_secs(20);

static START: OnceLock<Instant> = OnceLock::new();
static SETTLED: AtomicBool = AtomicBool::new(false);

fn set_priority(class: PROCESS_CREATION_FLAGS) {
    unsafe {
        let _ = SetPriorityClass(GetCurrentProcess(), class);
    }
}

pub fn begin() {
    let _ = START.set(Instant::now());
    set_priority(ABOVE_NORMAL_PRIORITY_CLASS);
    std::thread::spawn(|| {
        std::thread::sleep(BOOST_LIMIT);
        settle("timeout");
    });
}

pub fn mark(label: &str) {
    if let Some(start) = START.get() {
        crate::diagnostics::log(&format!("startup: {label} after {} ms", start.elapsed().as_millis()));
    }
}

pub fn settle(reason: &str) {
    if SETTLED.swap(true, Ordering::Relaxed) {
        return;
    }
    set_priority(NORMAL_PRIORITY_CLASS);
    mark(&format!("normal priority ({reason})"));
}


fn schtasks(args: &[&str]) -> Result<(), String> {
    let output = Command::new("schtasks").args(args).creation_flags(CREATE_NO_WINDOW)
        .output().map_err(|error| error.to_string())?;
    if output.status.success() { Ok(()) }
    else { Err(String::from_utf8_lossy(&output.stderr).trim().to_string()) }
}

fn task_state_from_xml(text: &str, exe: &std::path::Path) -> Option<bool> {
    let start = text.find("<Command>")?;
    let command = &text[start + "<Command>".len()..];
    let end = command.find("</Command>")?;
    let same = command[..end].replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
        .trim_matches('"').eq_ignore_ascii_case(&exe.to_string_lossy());
    same.then(|| !text.contains("<Enabled>false</Enabled>"))
}

fn decode_task_xml(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.get(1) == Some(&0) {
        let start = if bytes.starts_with(&[0xFF, 0xFE]) { 2 } else { 0 };
        let units: Vec<u16> = bytes[start..].chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        String::from_utf16_lossy(&units)
    } else { String::from_utf8_lossy(bytes).into_owned() }
}

fn owned_task_state(exe: &std::path::Path) -> Option<bool> {
    let output = Command::new("schtasks").args(["/query", "/tn", TASK_NAME, "/xml"])
        .creation_flags(CREATE_NO_WINDOW).output().ok()?;
    if !output.status.success() { return None; }
    task_state_from_xml(&decode_task_xml(&output.stdout), exe)
}

use std::path::{Path, PathBuf};
use windows::core::{Interface, PCWSTR};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IPersistFile, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};
use windows::Win32::UI::Shell::{SHGetKnownFolderPath, FOLDERID_Startup, IShellLinkW, ShellLink, KF_FLAG_CREATE};
use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_BINARY};

const SHORTCUT_NAME: &str = "DZ Island.lnk";
const APPROVED_FOLDER: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

fn wide(text: &str) -> Vec<u16> { text.encode_utf16().chain(Some(0)).collect() }

struct ComApartment(bool);
impl Drop for ComApartment {
    fn drop(&mut self) { if self.0 { unsafe { CoUninitialize(); } } }
}

fn startup_shortcut() -> Result<PathBuf, String> {
    unsafe {
        let raw = SHGetKnownFolderPath(&FOLDERID_Startup, KF_FLAG_CREATE, None).map_err(|e| e.to_string())?;
        let folder = raw.to_string().map(PathBuf::from).map_err(|e| e.to_string());
        CoTaskMemFree(Some(raw.0 as *const _));
        folder.map(|path| path.join(SHORTCUT_NAME))
    }
}

fn shortcut_target(path: &Path) -> Option<PathBuf> {
    if !path.is_file() { return None; }
    unsafe {
        let _com = ComApartment(CoInitializeEx(None, COINIT_MULTITHREADED).is_ok());
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).ok()?;
        let persist: IPersistFile = link.cast().ok()?;
        persist.Load(PCWSTR(wide(&path.to_string_lossy()).as_ptr()), STGM_READ).ok()?;
        let mut target = [0u16; 32768];
        link.GetPath(&mut target, std::ptr::null_mut(), 0).ok()?;
        let length = target.iter().position(|&c| c == 0).unwrap_or(target.len());
        Some(PathBuf::from(String::from_utf16_lossy(&target[..length])))
    }
}

fn create_shortcut(path: &Path, exe: &Path) -> Result<(), String> {
    unsafe {
        let _com = ComApartment(CoInitializeEx(None, COINIT_MULTITHREADED).is_ok());
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        link.SetPath(PCWSTR(wide(&exe.to_string_lossy()).as_ptr())).map_err(|e| e.to_string())?;
        if let Some(parent) = exe.parent() {
            link.SetWorkingDirectory(PCWSTR(wide(&parent.to_string_lossy()).as_ptr())).map_err(|e| e.to_string())?;
        }
        link.SetDescription(PCWSTR(wide("DZ Island").as_ptr())).map_err(|e| e.to_string())?;
        link.SetIconLocation(PCWSTR(wide(&exe.to_string_lossy()).as_ptr()), 0).map_err(|e| e.to_string())?;
        let persist: IPersistFile = link.cast().map_err(|e| e.to_string())?;
        persist.Save(PCWSTR(wide(&path.to_string_lossy()).as_ptr()), true).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn shortcut_enabled() -> Result<bool, String> {
    let path = startup_shortcut()?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    if !shortcut_target(&path).is_some_and(|target| target.to_string_lossy().eq_ignore_ascii_case(&exe.to_string_lossy())) {
        return Ok(false);
    }
    unsafe {
        let mut value = [0u8; 12];
        let mut size = value.len() as u32;
        let status = RegGetValueW(HKEY_CURRENT_USER, PCWSTR(wide(APPROVED_FOLDER).as_ptr()),
            PCWSTR(wide(SHORTCUT_NAME).as_ptr()), RRF_RT_REG_BINARY, None,
            Some(value.as_mut_ptr().cast()), Some(&mut size));
        if matches!(status.0, 2 | 3) { return Ok(true); } // No Explorer override means enabled.
        status.ok().map_err(|e| e.to_string())?;
        Ok(size > 0 && value[0] & 1 == 0)
    }
}

fn reset_shortcut_approval() -> Result<(), String> {
    unsafe {
        let status = RegDeleteKeyValueW(HKEY_CURRENT_USER, PCWSTR(wide(APPROVED_FOLDER).as_ptr()),
            PCWSTR(wide(SHORTCUT_NAME).as_ptr()));
        if matches!(status.0, 2 | 3) { return Ok(()); }
        status.ok().map_err(|e| e.to_string())
    }
}

fn enabled(app: &AppHandle) -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(shortcut_enabled()? || owned_task_state(&exe) == Some(true) || app.autolaunch().is_enabled().map_err(|e| e.to_string())?)
}

fn set_enabled(app: &AppHandle, on: bool) -> Result<bool, String> {
    if cfg!(debug_assertions) { return Err("Use a versão executável para configurar a inicialização do Windows.".into()); }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = startup_shortcut()?;
    if on {
        create_shortcut(&path, &exe)?;
        reset_shortcut_approval()?;
        if !shortcut_enabled()? { return Err("O Windows não confirmou a ativação da inicialização.".into()); }
    } else if path.exists() {
        // Only touch the island's own shortcut; leave other startup programs alone.
        if shortcut_target(&path).is_some_and(|target| target.to_string_lossy().eq_ignore_ascii_case(&exe.to_string_lossy())) {
            std::fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
    }
    // Consolidate legacy registration only after the replacement was verified.
    if owned_task_state(&exe).is_some() { schtasks(&["/delete", "/tn", TASK_NAME, "/f"])?; }
    app.autolaunch().disable().map_err(|e| e.to_string())?;
    let actual = enabled(app)?;
    if actual != on { return Err("O Windows não confirmou a alteração. Confira os aplicativos de inicialização.".into()); }
    Ok(actual)
}

#[tauri::command]
pub async fn get_autostart(app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || enabled(&app)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || set_enabled(&app, enabled)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod autostart_tests {
    use super::*;
    #[test]
    fn decodes_unicode_task_output() {
        let xml = "<Command>C:\\Ação\\Nectar.exe</Command>";
        let mut bytes = vec![0xFF, 0xFE];
        for unit in xml.encode_utf16() { bytes.extend_from_slice(&unit.to_le_bytes()); }
        assert_eq!(decode_task_xml(&bytes), xml);
        assert_eq!(decode_task_xml(xml.as_bytes()), xml);
    }
    #[test]
    fn legacy_task_checks_target_and_disabled_state() {
        let exe = Path::new(r"C:\Apps\DZ Island\Nectar.exe");
        let xml = r"<Task><Command>C:\Apps\DZ Island\Nectar.exe</Command><Enabled>true</Enabled></Task>";
        assert_eq!(task_state_from_xml(xml, exe), Some(true));
        assert_eq!(task_state_from_xml(&xml.replace("true", "false"), exe), Some(false));
        assert_eq!(task_state_from_xml(xml, Path::new(r"C:\Other\Nectar.exe")), None);
    }
    #[test]
    fn shortcut_round_trip_preserves_spaces_and_unicode() {
        let folder = std::env::temp_dir().join(format!("dz-startup-test-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("Test.lnk");
        let target = folder.join("Pasta com espaço").join("Nectar.exe");
        create_shortcut(&path, &target).unwrap();
        assert_eq!(shortcut_target(&path), Some(target));
        std::fs::remove_file(&path).unwrap();
        assert_eq!(shortcut_target(&path), None);
        std::fs::remove_dir(&folder).unwrap();
    }
}
