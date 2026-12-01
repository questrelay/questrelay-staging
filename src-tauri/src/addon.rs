use std::fs;
use std::path::{Path, PathBuf};

const ADDON_NAME: &str = "Wayfarer_Guide";
const DATA_NAME: &str = "Wayfarer_Data";

const ADDON_TOC: &str = include_str!("../../addon/Wayfarer_Guide/Wayfarer_Guide.toc");
const ADDON_FILES: &[(&str, &str)] = &[
    (
        "Libs/LibStub/LibStub.lua",
        include_str!("../../addon/Wayfarer_Guide/Libs/LibStub/LibStub.lua"),
    ),
    (
        "Libs/LibDeflate/LibDeflate.lua",
        include_str!("../../addon/Wayfarer_Guide/Libs/LibDeflate/LibDeflate.lua"),
    ),
    ("Core.lua", include_str!("../../addon/Wayfarer_Guide/Core.lua")),
    ("UI.lua", include_str!("../../addon/Wayfarer_Guide/UI.lua")),
    ("Compass.lua", include_str!("../../addon/Wayfarer_Guide/Compass.lua")),
    ("Profile.lua", include_str!("../../addon/Wayfarer_Guide/Profile.lua")),
    ("Gear.lua", include_str!("../../addon/Wayfarer_Guide/Gear.lua")),
    ("Automation.lua", include_str!("../../addon/Wayfarer_Guide/Automation.lua")),
    ("Commands.lua", include_str!("../../addon/Wayfarer_Guide/Commands.lua")),
];
const DATA_TOC: &str = include_str!("../../addon/Wayfarer_Data/Wayfarer_Data.toc");
const ADDON_BINARY_FILES: &[(&str, &[u8])] = &[
    (
        "Media/Arrow.tga",
        include_bytes!("../../addon/Wayfarer_Guide/Media/Arrow.tga"),
    ),
    (
        "Media/Disc.tga",
        include_bytes!("../../addon/Wayfarer_Guide/Media/Disc.tga"),
    ),
];

const FOREVER_CLIENTS: &[&str] = &["_forever_", "_classic_beta_"];

fn is_client_dir(path: &Path) -> bool {
    path.join("Interface").is_dir() || path.join("WTF").is_dir() || path.join("WoW.exe").is_file()
}

pub fn client_in(root: &Path) -> Option<PathBuf> {
    for name in FOREVER_CLIENTS {
        let client = root.join(name);
        if client.is_dir() {
            return Some(client);
        }
    }
    // The player may have chosen the client folder itself.
    if let Some(name) = root.file_name().and_then(|n| n.to_str()) {
        if FOREVER_CLIENTS.contains(&name) && is_client_dir(root) {
            return Some(root.to_path_buf());
        }
    }
    if is_client_dir(root) && root.join("Interface").is_dir() {
        return Some(root.to_path_buf());
    }
    None
}

fn root_of(path: &Path) -> PathBuf {
    if path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| FOREVER_CLIENTS.contains(&n))
    {
        return path.parent().unwrap_or(path).to_path_buf();
    }
    path.to_path_buf()
}

pub fn detect_wow_folder() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("WAYFARER_WOW_DIR") {
        let path = PathBuf::from(explicit);
        if client_in(&path).is_some() {
            return Some(root_of(&path));
        }
    }
    let usual = [
        "Program Files (x86)/World of Warcraft",
        "Program Files/World of Warcraft",
        "World of Warcraft",
        "Games/World of Warcraft",
        "Jeux/World of Warcraft",
        "Blizzard/World of Warcraft",
        "Battle.net/World of Warcraft",
    ];
    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        for drive in b'C'..=b'Z' {
            let base = PathBuf::from(format!("{}:\\", drive as char));
            if base.is_dir() {
                for item in usual {
                    candidates.push(base.join(item));
                }
            }
        }
        if let Some(data) = std::env::var_os("ProgramData") {
            candidates.extend(battle_net_paths(&PathBuf::from(data).join("Battle.net/Agent/product.db")));
        }
    } else if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/Applications/World of Warcraft"));
    } else if let Some(home) = std::env::var_os("HOME") {
        candidates.push(PathBuf::from(&home).join("Games/battlenet/drive_c/Program Files (x86)/World of Warcraft"));
        candidates.push(PathBuf::from(&home).join(".wine/drive_c/Program Files (x86)/World of Warcraft"));
    }
    for candidate in candidates {
        if client_in(&candidate).is_some() {
            return Some(candidate);
        }
    }
    None
}

fn battle_net_paths(db: &Path) -> Vec<PathBuf> {
    let Ok(bytes) = fs::read(db) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for run in bytes.split(|b| !(0x20..0x7f).contains(b)) {
        let Ok(text) = std::str::from_utf8(run) else {
            continue;
        };
        if !text.contains("World of Warcraft") {
            continue;
        }
        let bytes = text.as_bytes();
        let start = bytes
            .windows(3)
            .position(|w| w[0].is_ascii_alphabetic() && w[1] == b':' && (w[2] == b'/' || w[2] == b'\\'));
        if let Some(start) = start {
            let path = text[start..].replace('/', "\\");
            out.push(PathBuf::from(path));
        }
    }
    out
}

pub fn write_addon_files(addons: &Path) -> Result<(), String> {
    let dir = addons.join(ADDON_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    fs::write(dir.join(format!("{ADDON_NAME}.toc")), ADDON_TOC)
        .map_err(|e| format!("Could not write the addon TOC: {e}"))?;
    for (name, body) in ADDON_FILES {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
        }
        fs::write(&path, body).map_err(|e| format!("Could not write {name}: {e}"))?;
    }
    for (name, body) in ADDON_BINARY_FILES {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
        }
        fs::write(&path, body).map_err(|e| format!("Could not write {name}: {e}"))?;
    }
    Ok(())
}

pub fn write_data_addon(addons: &Path, lua: &str) -> Result<PathBuf, String> {
    let dir = addons.join(DATA_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    fs::write(dir.join(format!("{DATA_NAME}.toc")), DATA_TOC)
        .map_err(|e| format!("Could not write the data TOC: {e}"))?;
    let guides = dir.join("Guides.lua");
    fs::write(&guides, lua).map_err(|e| format!("Could not write the guide data: {e}"))?;
    Ok(guides)
}

/// WoW names SavedVariables after the addon folder, so the guide addon writes
/// `Wayfarer_Guide.lua`. The file lives either per account or per character, so
/// look for any `Wayfarer*.lua` under `SavedVariables` and keep the one that
/// carries a profile.
fn is_profile_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    if !name.starts_with("Wayfarer") || !name.ends_with(".lua") {
        return false;
    }
    fs::read_to_string(path)
        .map(|text| text.contains("WayfarerProfileJSON"))
        .unwrap_or(false)
}

fn collect_profiles(dir: &Path, depth: usize, out: &mut Vec<(PathBuf, std::time::SystemTime)>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            collect_profiles(&path, depth + 1, out);
        } else if is_profile_file(&path) {
            if let Ok(modified) = entry.metadata().and_then(|meta| meta.modified()) {
                out.push((path, modified));
            }
        }
    }
}

pub fn find_profile(client: &Path) -> Option<PathBuf> {
    let accounts = client.join("WTF").join("Account");
    let mut found = Vec::new();
    collect_profiles(&accounts, 0, &mut found);
    found.sort_by(|a, b| b.1.cmp(&a.1));
    found.into_iter().next().map(|(path, _)| path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wayfarer-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn finds_the_profile_named_after_the_addon_folder() {
        let client = scratch("account-profile");
        let saved = client.join("WTF").join("Account").join("123#1").join("SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        fs::write(
            saved.join("Wayfarer_Guide.lua"),
            "WayfarerDB = {}\nWayfarerProfileJSON = \"{}\"\n",
        )
        .unwrap();
        // A file without a profile must not be picked up.
        fs::write(saved.join("Wayfarer_Data.lua"), "return true\n").unwrap();

        let found = find_profile(&client).expect("the account profile should be found");
        assert_eq!(found, saved.join("Wayfarer_Guide.lua"));
        let _ = fs::remove_dir_all(&client);
    }

    #[test]
    fn finds_a_profile_written_per_character() {
        let client = scratch("character-profile");
        let saved = client
            .join("WTF")
            .join("Account")
            .join("123#1")
            .join("70")
            .join("Hero-Realm")
            .join("SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        let profile = saved.join("Wayfarer_Guide.lua");
        fs::write(&profile, "WayfarerProfileJSON = \"{}\"\n").unwrap();

        assert_eq!(find_profile(&client).as_deref(), Some(profile.as_path()));
        let _ = fs::remove_dir_all(&client);
    }

    #[test]
    fn returns_none_without_a_profile() {
        let client = scratch("no-profile");
        fs::create_dir_all(client.join("WTF").join("Account").join("123#1")).unwrap();
        assert!(find_profile(&client).is_none());
        let _ = fs::remove_dir_all(&client);
    }
}
