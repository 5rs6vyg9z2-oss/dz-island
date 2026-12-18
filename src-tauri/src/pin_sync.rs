//! Identity and addition policy. Windows pins never remove/reorder custom dock pins.
use crate::types::AppInfo;
use std::collections::HashSet;

pub fn identity(app: &AppInfo) -> String {
    let path = app.path.replace('/', "\\").to_lowercase();
    // Squirrel applications move between version directories without being re-pinned.
    let mut parts = path.split('\\').map(|part| {
        if part.strip_prefix("app-").is_some_and(|version| version.starts_with(|c: char| c.is_ascii_digit())) { "app-*" } else { part }
    }).map(String::from).collect::<Vec<_>>();
    let mut args = app.args.as_deref().unwrap_or("").trim().to_string();
    let tokens = args.split_whitespace().map(String::from).collect::<Vec<_>>();
    if tokens.len() == 2 && tokens[0].eq_ignore_ascii_case("--processStart") {
        let executable = tokens[1].trim_matches('"').to_lowercase();
        if executable.ends_with(".exe") && !executable.contains(['\\', '/']) {
            parts.pop();
            if parts.last().is_none_or(|part| part != "app-*") { parts.push("app-*".into()); }
            parts.push(executable);
            args.clear();
        }
    }
    format!("{}\0{}", parts.join("\\"), args)
}

pub fn merge(current: &mut Vec<AppInfo>, windows: &[AppInfo], previous: &[String]) -> usize {
    let previous: HashSet<_> = previous.iter().cloned().collect();
    let source_keys: HashSet<_> = windows.iter().map(identity).collect();
    let mut seen = HashSet::new();
    let before = current.len();
    current.retain(|app| { let key = identity(app); !source_keys.contains(&key) || seen.insert(key) });
    let mut changed = before - current.len();
    let mut known: HashSet<_> = current.iter().map(identity).collect();
    for app in windows {
        let key = identity(app);
        if let Some(existing) = current.iter_mut().find(|existing| identity(existing) == key) {
            if existing.path != app.path && existing.path.to_lowercase().contains("\\app-") {
                existing.path = app.path.clone();
                existing.executable = app.executable.clone();
                changed += 1;
            }
        } else if !previous.contains(&key) && known.insert(key) {
            current.push(app.clone());
            changed += 1;
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    fn app(path: &str, args: Option<&str>) -> AppInfo {
        AppInfo { name: path.into(), path: path.into(), args: args.map(String::from), icon: None, is_running: false, hwnd: None, executable: None, all_hwnds: None }
    }
    #[test]
    fn appends_new_windows_pins_without_removing_or_reordering_custom_pins() {
        let mut current = vec![app("custom.exe", None), app("existing.exe", None)];
        assert_eq!(merge(&mut current, &[app("existing.exe", None), app("new.exe", None)], &[]), 1);
        assert_eq!(current.iter().map(|a| a.path.as_str()).collect::<Vec<_>>(), ["custom.exe", "existing.exe", "new.exe"]);
    }
    #[test]
    fn manual_dock_unpin_stays_removed_until_windows_repin() {
        let windows = vec![app("app.exe", None)];
        let previous = windows.iter().map(identity).collect::<Vec<_>>();
        let mut current = vec![];
        assert_eq!(merge(&mut current, &windows, &previous), 0);
        // After Windows removes its pin the source snapshot is empty; a repin is new.
        assert_eq!(merge(&mut current, &windows, &[]), 1);
        assert_eq!(merge(&mut current, &windows, &[]), 0);
    }
    #[test]
    fn different_launcher_arguments_are_distinct_apps() {
        let mut current = vec![app("javaw.exe", Some("-jar first.jar"))];
        assert_eq!(merge(&mut current, &[app("javaw.exe", Some("-jar second.jar"))], &[]), 1);
    }
    #[test]
    fn paths_ignore_case_but_arguments_keep_their_meaning() {
        assert_eq!(identity(&app("C:/Apps/APP.exe", None)), identity(&app("c:\\apps\\app.EXE", Some(""))));
        assert_ne!(identity(&app("browser.exe", Some("https://site/Case"))), identity(&app("browser.exe", Some("https://site/case"))));
    }
    #[test]
    fn squirrel_updates_do_not_duplicate_a_pin() {
        assert_eq!(identity(&app("C:\\Discord\\app-1.0.1\\Discord.exe", None)), identity(&app("C:\\Discord\\app-1.0.2\\Discord.exe", None)));
    }
    #[test]
    fn squirrel_launchers_and_versioned_targets_have_one_identity() {
        let target = app("C:\\Discord\\app-1.0.2\\Discord.exe", None);
        assert_eq!(identity(&target), identity(&app("C:\\Discord\\Discord.exe", Some("--processStart Discord.exe"))));
        assert_eq!(identity(&target), identity(&app("C:\\Discord\\Update.exe", Some("--processStart Discord.exe"))));
    }
    #[test]
    fn duplicate_legacy_launcher_is_removed_while_first_pin_keeps_its_position() {
        let mut current = vec![app("custom.exe", None), app("C:\\Discord\\app-1.0.1\\Discord.exe", None), app("C:\\Discord\\Discord.exe", Some("--processStart Discord.exe"))];
        let target = app("C:\\Discord\\app-1.0.2\\Discord.exe", None);
        assert_eq!(merge(&mut current, &[target.clone()], &[]), 2);
        assert_eq!(current.len(), 2);
        assert_eq!(current[0].path, "custom.exe");
        assert_eq!(current[1].path, target.path);
    }
    #[test]
    fn squirrel_target_is_refreshed_in_place_without_losing_custom_name_or_order() {
        let mut current = vec![app("custom.exe", None), app("C:\\Discord\\app-1.0.1\\Discord.exe", None)];
        current[1].name = "Meu Discord".into();
        let source = app("C:\\Discord\\app-1.0.2\\Discord.exe", None);
        let previous = vec![identity(&source)];
        assert_eq!(merge(&mut current, &[source.clone()], &previous), 1);
        assert_eq!(current.len(), 2);
        assert_eq!(current[0].path, "custom.exe");
        assert_eq!(current[1].path, source.path);
        assert_eq!(current[1].name, "Meu Discord");
    }
    #[test]
    fn empty_windows_source_preserves_custom_dock() {
        let mut current = vec![app("custom.exe", None)];
        assert_eq!(merge(&mut current, &[], &[]), 0);
        assert_eq!(current.len(), 1);
    }
}
