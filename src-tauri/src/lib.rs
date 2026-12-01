mod addon;

use chrono::{DateTime, Utc};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::SystemTime;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonStatus {
    found: bool,
    wow_dir: Option<String>,
    client: Option<String>,
    addon_installed: bool,
    data_written_at: Option<String>,
    profile_found: bool,
    profile_path: Option<String>,
    message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    installed: bool,
    path: Option<String>,
    message: String,
}

fn timestamp(time: SystemTime) -> Option<String> {
    let date: DateTime<Utc> = time.into();
    Some(date.to_rfc3339())
}

fn resolve_client(wow_dir: Option<String>) -> Option<(PathBuf, PathBuf)> {
    let root = wow_dir
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
        .or_else(addon::detect_wow_folder)?;
    addon::client_in(&root).map(|client| (root, client))
}

fn status_for(root: Option<PathBuf>, client: Option<PathBuf>) -> AddonStatus {
    let Some(client) = client else {
        return AddonStatus {
            found: false,
            wow_dir: root.map(|p| p.display().to_string()),
            client: None,
            addon_installed: false,
            data_written_at: None,
            profile_found: false,
            profile_path: None,
            message: "No WoW Forever client folder (_forever_ or _classic_beta_) was found. Choose the World of Warcraft folder that contains it.".into(),
        };
    };
    let addons = client.join("Interface").join("AddOns");
    let guide = addons.join(addon::ADDON_NAME);
    let data = addons.join(addon::DATA_NAME);
    let data_file = data.join("Guides.lua");
    let data_written_at = fs::metadata(&data_file)
        .and_then(|m| m.modified())
        .ok()
        .and_then(timestamp);
    let profile = addon::find_profile(&client);
    let installed = guide.is_dir();
    let message = if installed {
        if data_written_at.is_some() {
            "The guide addon and guide data are installed. Use /qr in game.".into()
        } else {
            "The guide addon is installed. Write a guide from the app to add its data.".into()
        }
    } else if addons.is_dir() {
        "WoW Forever was found. Install the addon files to finish setup.".into()
    } else {
        "The Forever client was found, but its Interface/AddOns folder is not there yet. Start the game once.".into()
    };
    AddonStatus {
        found: true,
        wow_dir: root.map(|p| p.display().to_string()),
        client: Some(client.display().to_string()),
        addon_installed: installed,
        data_written_at,
        profile_found: profile.is_some(),
        profile_path: profile.map(|p| p.display().to_string()),
        message,
    }
}

#[tauri::command]
fn detect_wow_folder() -> Option<String> {
    addon::detect_wow_folder().map(|p| p.display().to_string())
}

#[tauri::command]
fn addon_status(wow_dir: Option<String>) -> AddonStatus {
    let root = wow_dir
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
        .or_else(addon::detect_wow_folder);
    let client = root.as_ref().and_then(|r| addon::client_in(r));
    status_for(root, client)
}

#[tauri::command]
fn install_addon_files(wow_dir: Option<String>) -> Result<InstallResult, String> {
    let (root, client) = resolve_client(wow_dir)
        .ok_or("World of Warcraft Forever was not found. Choose the game folder in Settings.")?;
    let addons = client.join("Interface").join("AddOns");
    fs::create_dir_all(&addons).map_err(|e| format!("Could not create {}: {e}", addons.display()))?;
    addon::write_addon_files(&addons, addon::InstallMode::Repair)?;
    let _ = root;
    Ok(InstallResult {
        installed: true,
        path: Some(addons.join(addon::ADDON_NAME).display().to_string()),
        message: "The guide addon was installed. Restart the game once if it is running.".into(),
    })
}

#[tauri::command]
fn install_addon(wow_dir: Option<String>, lua: String) -> Result<InstallResult, String> {
    let (_root, client) = resolve_client(wow_dir)
        .ok_or("World of Warcraft Forever was not found. Choose the game folder in Settings.")?;
    let addons = client.join("Interface").join("AddOns");
    fs::create_dir_all(&addons).map_err(|e| format!("Could not create {}: {e}", addons.display()))?;
    // Writing a guide through a single button must leave a usable addon even if
    // the guide files were never installed separately.
    addon::write_addon_files(&addons, addon::InstallMode::WithGuide)?;
    let path = addon::write_data_addon(&addons, &lua)?;
    Ok(InstallResult {
        installed: true,
        path: Some(path.display().to_string()),
        message: "Guides written to the game. Open the guide in game with /qr.".into(),
    })
}

#[tauri::command]
fn read_profile(wow_dir: Option<String>) -> Result<Option<String>, String> {
    let Some((_root, client)) = resolve_client(wow_dir) else {
        return Ok(None);
    };
    let Some(path) = addon::find_profile(&client) else {
        return Ok(None);
    };
    fs::read_to_string(&path)
        .map(Some)
        .map_err(|e| format!("Could not read {}: {e}", path.display()))
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
    }
    fs::write(&path, contents).map_err(|e| format!("Could not write {}: {e}", path.display()))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not read {path}: {e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            detect_wow_folder,
            addon_status,
            install_addon_files,
            install_addon,
            read_profile,
            write_text_file,
            read_text_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Quest Relay");
}
