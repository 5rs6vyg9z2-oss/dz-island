use serde::Deserialize;
use std::sync::OnceLock;

static KIND: OnceLock<String> = OnceLock::new();

fn detect() -> String {
    let result = (|| -> Option<&'static str> {
        #[derive(Deserialize)]
        #[serde(rename_all = "PascalCase")]
        struct Enclosure { chassis_types: Option<Vec<u16>> }
        #[derive(Deserialize)]
        struct System { #[serde(rename = "PCSystemType")] system_type: Option<u16> }
        let com = wmi::COMLibrary::new().ok()?;
        let connection = wmi::WMIConnection::new(com).ok()?;
        let chassis: Vec<Enclosure> = connection.raw_query("SELECT ChassisTypes FROM Win32_SystemEnclosure").unwrap_or_default();
        let systems: Vec<System> = connection.raw_query("SELECT PCSystemType FROM Win32_ComputerSystem").unwrap_or_default();
        let values: Vec<u16> = chassis.into_iter().flat_map(|e| e.chassis_types.unwrap_or_default()).collect();
        Some(crate::computer_kind::classify(&values, systems.first().and_then(|s| s.system_type)))
    })().unwrap_or("unknown").to_string();
    crate::diagnostics::log(&format!("computer: firmware kind={result}"));
    result
}

#[tauri::command]
pub async fn get_computer_kind() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| KIND.get_or_init(detect).clone()).await.map_err(|e| e.to_string())
}
