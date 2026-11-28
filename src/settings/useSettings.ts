import { useState, useEffect, useCallback, useRef } from "react";
import { parseCcLayout, parsePanelOrder, type CcLayout, type PanelId } from "../panelOrder";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import type { UpdateCheckResult } from "../updater";
import { useSettingsSync } from "../hooks/useSettingsSync";
import { hexToHsl, DEFAULT_ACCENT_COLOR, STYLE_OPACITY, type ThemePreset } from "../theme";
import { DEFAULT_DUAL_CLOCK_ZONE } from "../dualClock";
import type { WidgetConfig, MonitorInfo, MonitorMode } from "./types";

function saveSetting(key: string, value: string) {
  localStorage.setItem(key, value);
  invoke("save_setting", { key, value }).catch(console.error);
}

function readBool(val: string | null): boolean {
  return val === "true";
}

export const DOCK_MENU_IDS = ["calendar", "settings", "taskmgr", "restart", "clearicons", "quit"];

function parseMenuItems(val: unknown): string[] {
  try {
    const parsed = typeof val === "string" ? JSON.parse(val) : val;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => DOCK_MENU_IDS.includes(id)) : DOCK_MENU_IDS;
  } catch {
    return DOCK_MENU_IDS;
  }
}

export interface HiddenDockApp { id: string; name: string }

function parseHiddenApps(val: unknown): HiddenDockApp[] {
  try {
    const parsed = typeof val === "string" ? JSON.parse(val) : val;
    return Array.isArray(parsed)
      ? parsed.filter((h): h is HiddenDockApp => !!h && typeof h.id === "string" && typeof h.name === "string")
      : [];
  } catch {
    return [];
  }
}

function parseDrives(val: string | null): string[] {
  try {
    const parsed = JSON.parse(val ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((d): d is string => typeof d === "string") : [];
  } catch {
    return [];
  }
}

export function useSettings() {
  const [autostart, setAutostart] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(true);
  const [autostartError, setAutostartError] = useState('');
  const autostartLock = useRef(false);
  const [weatherEnabled, setWeatherEnabled] = useState(true);
  const [calendarEnabled, setCalendarEnabled] = useState(true);
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [timerSoundEnabled, setTimerSoundEnabled] = useState(true);
  const [notchTimerProgress, setNotchTimerProgress] = useState(
    () => localStorage.getItem("dz-island-notch-timer-progress") !== "false"
  );
  const [stopwatchEnabled, setStopwatchEnabled] = useState(true);
  const [dualClockEnabled, setDualClockEnabled] = useState(
    () => localStorage.getItem("dz-island-dual-clock-enabled") === "true"
  );
  const [dualClockZone, setDualClockZone] = useState(
    () => localStorage.getItem("dz-island-dual-clock-zone") || DEFAULT_DUAL_CLOCK_ZONE
  );
  const [dualClockLabel, setDualClockLabel] = useState(
    () => localStorage.getItem("dz-island-dual-clock-label") || DEFAULT_DUAL_CLOCK_ZONE
  );
  const [musicModeEnabled, setMusicModeEnabled] = useState(true);
  const [musicCompactNotch, setMusicCompactNotch] = useState(true);
  const [agentApi, setAgentApi] = useState(() => localStorage.getItem("dz-island-agent-api") === "true");
  const [notchScrollVolume, setNotchScrollVolume] = useState(
    () => localStorage.getItem("dz-island-notch-scroll-volume") === "true"
  );
  const [rememberMode, setRememberMode] = useState(
    () => localStorage.getItem("dz-island-notch-remember-mode") === "true"
  );
  const [shelfPersist, setShelfPersist] = useState(
    () => localStorage.getItem("dz-island-shelf-persist") === "true"
  );
  const [volumeOverlayEnabled, setVolumeOverlayEnabled] = useState(true);
  const [volumeEdgeEnabled, setVolumeEdgeEnabled] = useState(
    () => localStorage.getItem("dz-island-volume-edge-enabled") !== "false"
  );
  const [brightnessOverlayEnabled, setBrightnessOverlayEnabled] = useState(
    () => localStorage.getItem("dz-island-brightness-overlay-enabled") !== "false"
  );
  const [brightnessEdgeEnabled, setBrightnessEdgeEnabled] = useState(
    () => localStorage.getItem("dz-island-brightness-edge-enabled") !== "false"
  );
  const [mediaAmbienceEnabled, setMediaAmbienceEnabled] = useState(true);
  const [mediaCompactGlowEnabled, setMediaCompactGlowEnabled] = useState(true);
  const [mediaArtworkThemeEnabled, setMediaArtworkThemeEnabled] = useState(
    () => localStorage.getItem("dz-island-media-artwork-theme") === "true"
  );
  const [mediaLayout, setMediaLayout] = useState<"classic" | "compact">(
    () => (localStorage.getItem("dz-island-media-layout") as "classic" | "compact") || "classic"
  );
  const [cornersEnabled, setCornersEnabled] = useState(
    () => localStorage.getItem("dz-island-corners-enabled") === "true"
  );
  const [showUpdateIndicator, setShowUpdateIndicator] = useState(
    () => localStorage.getItem("dz-island-show-update-indicator") !== "false"
  );
  const [timeFormat24h, setTimeFormat24h] = useState(
    () => localStorage.getItem("dz-island-time-format-24h") === "true"
  );
  const [legacyMode, setLegacyMode] = useState(
    () => localStorage.getItem("dz-island-legacy-mode") === "true"
  );
  const [ramSaver, setRamSaver] = useState(
    () => localStorage.getItem("dz-island-ram-saver") === "true"
  );
  const [ramUltra, setRamUltra] = useState(
    () => localStorage.getItem("dz-island-ram-ultra") === "true"
  );
  const [tempUnitFahrenheit, setTempUnitFahrenheit] = useState(false);
  const [cityName, setCityName] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [citySearchResults, setCitySearchResults] = useState<
    Array<{ name: string; country: string; latitude: number; longitude: number }>
  >([]);
  const [showCityDropdown, setShowCityDropdown] = useState(false);
  const [statusWidgets, setStatusWidgets] = useState<WidgetConfig>({
    left: ["weather"],
    right: ["battery"],
  });
  const [dockEnabled, setDockEnabled] = useState(true);
  const [dockPreviewEnabled, setDockPreviewEnabled] = useState(true);
  const [dockAttentionEnabled, setDockAttentionEnabled] = useState(true);
  const [dockConsoleWindows, setDockConsoleWindows] = useState(() => localStorage.getItem("dz-island-dock-console-windows") === "true");
  const [dockSearchEnabled, setDockSearchEnabled] = useState(true);
  const [dockSearchProvider, setDockSearchProvider] = useState(
    () => localStorage.getItem("dz-island-dock-search-provider") || "windows"
  );
  const [dockSearchShortcut, setDockSearchShortcut] = useState(
    () => localStorage.getItem("dz-island-dock-search-shortcut") || ""
  );
  const [dockCalendarEnabled, setDockCalendarEnabled] = useState(true);
  const [dockTray, setDockTray] = useState(
    () => localStorage.getItem("dz-island-dock-tray-enabled") !== "false"
  );
  const [dockShowDesktop, setDockShowDesktop] = useState(
    () => localStorage.getItem("dz-island-dock-show-desktop-corner") === "true"
  );
  const [panelControlCenter, setPanelControlCenter] = useState(
    () => localStorage.getItem("dz-island-panel-control-center-enabled") !== "false"
  );
  const [panelOrder, setPanelOrder] = useState<PanelId[] | null>(
    () => parsePanelOrder(localStorage.getItem("dz-island-panel-order"))
  );
  const [ccLayout, setCcLayout] = useState<CcLayout>(
    () => parseCcLayout(localStorage.getItem("dz-island-cc-layout"))
  );
  const [panelStatus, setPanelStatus] = useState(
    () => localStorage.getItem("dz-island-panel-status-enabled") !== "false"
  );
  const [panelShelf, setPanelShelf] = useState(
    () => localStorage.getItem("dz-island-panel-shelf-enabled") !== "false"
  );
  const [dockTaskView, setDockTaskView] = useState(
    () => localStorage.getItem("dz-island-dock-taskview-enabled") === "true"
  );
  const [dockRecycle, setDockRecycle] = useState(
    () => localStorage.getItem("dz-island-dock-recycle-enabled") === "true"
  );
  const [dockMenuItems, setDockMenuItems] = useState<string[]>(() => parseMenuItems(localStorage.getItem("dz-island-dock-menu-items")));
  const [dockIndicator, setDockIndicator] = useState(() => localStorage.getItem("dz-island-dock-indicator") ?? "bar");
  const [panelScrollDirection, setPanelScrollDirection] = useState(() => localStorage.getItem("dz-island-notch-scroll-direction") ?? "down");
  const [weekStart, setWeekStart] = useState(() => localStorage.getItem("dz-island-week-start") ?? "auto");
  const [dockDrives, setDockDrives] = useState<string[]>(() => parseDrives(localStorage.getItem("dz-island-dock-drives")));
  const [hiddenDockApps, setHiddenDockApps] = useState<HiddenDockApp[]>(() => parseHiddenApps(localStorage.getItem("dz-island-dock-hidden-apps")));
  const [dockIconOnly, setDockIconOnly] = useState(
    () => localStorage.getItem("dz-island-dock-icon-only") === "true"
  );
  const [startIcon, setStartIcon] = useState(
    () => localStorage.getItem("dz-island-start-icon") || "default"
  );
  const [dockAdaptive, setDockAdaptive] = useState(
    () => localStorage.getItem("dz-island-dock-adaptive") === "true"
  );
  const [dockWinNumberEnabled, setDockWinNumberEnabled] = useState(
    () => localStorage.getItem("dz-island-dock-win-number-enabled") !== "false"
  );
  const [dockMixedReorder, setDockMixedReorder] = useState(
    () => localStorage.getItem("dz-island-dock-mixed-reorder") === "true"
  );
  const [dockMode, setDockMode] = useState(() => {
    const raw = localStorage.getItem("dz-island-dock-mode") || "smart";
    return raw === "auto-hide" ? "smart" : raw;
  });
  const [notchMode, setNotchMode] = useState("fixed");
  const [dockMonitorMode, setDockMonitorMode] = useState<MonitorMode>(
    () => (localStorage.getItem("dz-island-dock-monitor-mode") as MonitorMode) || "primary"
  );
  const [dockMonitorId, setDockMonitorId] = useState(
    () => localStorage.getItem("dz-island-dock-monitor-id") || ""
  );
  const [notchMonitorMode, setNotchMonitorMode] = useState<MonitorMode>(
    () => (localStorage.getItem("dz-island-notch-monitor-mode") as MonitorMode) || "primary"
  );
  const [notchMonitorId, setNotchMonitorId] = useState(
    () => localStorage.getItem("dz-island-notch-monitor-id") || ""
  );
  const [dockModeByMonitor, setDockModeByMonitor] = useState<Record<string, string>>({});
  const [notchModeByMonitor, setNotchModeByMonitor] = useState<Record<string, string>>({});
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [lowBatteryThreshold, setLowBatteryThreshold] = useState(20);
  const [hasBattery, setHasBattery] = useState(() => localStorage.getItem("dz-island-has-battery") !== "false");
  const [updateStatus, setUpdateStatus] = useState<
    "idle" | "checking" | "available" | "uptodate" | "error" | "downloading" | "installing"
  >("idle");
  const [updateVersion, setUpdateVersion] = useState("");
  const [appVersion, setAppVersion] = useState("");
  const [autoUpdate, setAutoUpdate] = useState(
    () => localStorage.getItem("dz-island-auto-update") === "true"
  );
  const [prereleaseChannel, setPrereleaseChannel] = useState(
    () => localStorage.getItem("dz-island-update-channel") === "prerelease"
  );
  const [scale, setScale] = useState(
    () => parseFloat(localStorage.getItem("dz-island-scale") || "1.0")
  );
  const [themeMode, setThemeMode] = useState(
    () => localStorage.getItem("dz-island-theme-mode") || "dark"
  );
  const [themeColor, setThemeColor] = useState(
    () => localStorage.getItem("dz-island-theme-color") || "#007aff"
  );
  const [themeOpacity, setThemeOpacity] = useState(() => {
    const val = localStorage.getItem("dz-island-theme-opacity");
    return val !== null ? parseFloat(val) : 0.8;
  });
  const [themeSaturation, setThemeSaturation] = useState(() => {
    const val = localStorage.getItem("dz-island-theme-saturation");
    return val !== null ? parseFloat(val) : 0.5;
  });
  const [themeBrightness, setThemeBrightness] = useState(() => {
    const val = localStorage.getItem("dz-island-theme-brightness");
    return val !== null ? parseFloat(val) : 0.15;
  });
  const [themeStyle, setThemeStyle] = useState(() => localStorage.getItem("dz-island-theme-style") || "solid");
  const [themeAccent, setThemeAccent] = useState(() => localStorage.getItem("dz-island-theme-accent") || "mono");
  const [themeAccentColor, setThemeAccentColor] = useState(
    () => localStorage.getItem("dz-island-theme-accent-color") || DEFAULT_ACCENT_COLOR
  );
  const [exportStatus, setExportStatus] = useState<"idle" | "exporting" | "success" | "error">("idle");
  const [importStatus, setImportStatus] = useState<"idle" | "importing" | "success" | "error">("idle");
  const [resetStatus, setResetStatus] = useState<"idle" | "confirm" | "resetting">("idle");
  const [uninstallStatus, setUninstallStatus] = useState<"idle" | "confirm" | "uninstalling" | "error">("idle");
  const [uninstallError, setUninstallError] = useState("");

  // ── Load all settings from backend + localStorage ──
  const loadAllSettings = useCallback(async () => {
    try {
      const settings: Record<string, string> = await invoke("load_settings");
      const getVal = (key: string) => {
        const val = settings[key];
        if (val !== undefined && val !== null) return String(val);
        return localStorage.getItem(key);
      };

      const apply = <T>(val: string | null, setter: (v: T) => void, transform: (v: string) => T) => {
        if (val !== null) setter(transform(val));
      };

      apply(getVal("dz-island-weather-enabled"), setWeatherEnabled, readBool);
      apply(getVal("dz-island-calendar-enabled"), setCalendarEnabled, readBool);
      apply(getVal("dz-island-timer-enabled") ?? getVal("dz-island-calendar-enabled"), setTimerEnabled, readBool);
      apply(getVal("dz-island-timer-sound-enabled"), setTimerSoundEnabled, readBool);
      apply(getVal("dz-island-notch-timer-progress"), setNotchTimerProgress, readBool);
      apply(getVal("dz-island-stopwatch-enabled") ?? getVal("dz-island-calendar-enabled"), setStopwatchEnabled, readBool);
      apply(getVal("dz-island-dual-clock-enabled"), setDualClockEnabled, readBool);
      apply(getVal("dz-island-dual-clock-zone"), setDualClockZone, (v) => v);
      apply(getVal("dz-island-dual-clock-label"), setDualClockLabel, (v) => v);
      apply(getVal("dz-island-music-mode-enabled"), setMusicModeEnabled, readBool);
      apply(getVal("dz-island-music-compact-notch"), setMusicCompactNotch, readBool);
      apply(getVal("dz-island-notch-scroll-volume"), setNotchScrollVolume, (v) => v === "true");
      apply(getVal("dz-island-agent-api"), setAgentApi, (v) => v === "true");
      apply(getVal("dz-island-shelf-persist"), setShelfPersist, (v) => v === "true");
      apply(getVal("dz-island-notch-remember-mode"), setRememberMode, (v) => v === "true");
      apply(getVal("dz-island-volume-overlay-enabled"), setVolumeOverlayEnabled, readBool);
      apply(getVal("dz-island-brightness-overlay-enabled"), setBrightnessOverlayEnabled, readBool);
      apply(getVal("dz-island-media-ambience-enabled"), setMediaAmbienceEnabled, readBool);
      apply(getVal("dz-island-media-compact-glow-enabled"), setMediaCompactGlowEnabled, readBool);
      apply(getVal("dz-island-media-artwork-theme"), setMediaArtworkThemeEnabled, (v) => v === "true");
      apply(getVal("dz-island-corners-enabled"), setCornersEnabled, readBool);
      apply(getVal("dz-island-time-format-24h"), setTimeFormat24h, readBool);
      apply(getVal("dz-island-legacy-mode"), setLegacyMode, readBool);
      apply(getVal("dz-island-show-update-indicator"), setShowUpdateIndicator, readBool);
      apply(getVal("dz-island-ram-saver"), setRamSaver, (v) => v === "true");
      apply(getVal("dz-island-ram-ultra"), setRamUltra, readBool);
      apply(getVal("dz-island-auto-update"), setAutoUpdate, readBool);
      apply(getVal("dz-island-update-channel"), setPrereleaseChannel, (v) => v === "prerelease");
      apply(getVal("dz-island-volume-edge-enabled"), setVolumeEdgeEnabled, readBool);
      apply(getVal("dz-island-brightness-edge-enabled"), setBrightnessEdgeEnabled, readBool);
      apply(getVal("dz-island-dock-enabled"), setDockEnabled, readBool);
      apply(getVal("dz-island-dock-preview-enabled"), setDockPreviewEnabled, readBool);
      apply(getVal("dz-island-dock-attention-enabled"), setDockAttentionEnabled, (v) => v !== "false");
      apply(getVal("dz-island-dock-console-windows"), setDockConsoleWindows, readBool);
      apply(getVal("dz-island-dock-search-enabled"), setDockSearchEnabled, readBool);
      apply(getVal("dz-island-dock-search-provider"), setDockSearchProvider, (v) => v);
      apply(getVal("dz-island-dock-search-shortcut"), setDockSearchShortcut, (v) => v);
      apply(getVal("dz-island-dock-calendar-enabled"), setDockCalendarEnabled, readBool);
      apply(getVal("dz-island-dock-tray-enabled"), setDockTray, (v) => v !== "false");
      apply(getVal("dz-island-dock-taskview-enabled"), setDockTaskView, readBool);
      apply(getVal("dz-island-dock-show-desktop-corner"), setDockShowDesktop, readBool);
      apply(getVal("dz-island-panel-control-center-enabled"), setPanelControlCenter, (v) => v !== "false");
      apply(getVal("dz-island-panel-shelf-enabled"), setPanelShelf, (v) => v !== "false");
      apply(getVal("dz-island-panel-status-enabled"), setPanelStatus, (v) => v !== "false");
      apply(getVal("dz-island-panel-order"), setPanelOrder, (v) => parsePanelOrder(v));
      apply(getVal("dz-island-cc-layout"), setCcLayout, (v) => parseCcLayout(v));
      apply(getVal("dz-island-dock-recycle-enabled"), setDockRecycle, readBool);
      apply(getVal("dz-island-week-start"), setWeekStart, (v) => v ?? "auto");
      apply(getVal("dz-island-notch-scroll-direction"), setPanelScrollDirection, (v) => v);
      apply(getVal("dz-island-dock-indicator"), setDockIndicator, (v) => v);
      apply(getVal("dz-island-dock-menu-items"), setDockMenuItems, parseMenuItems);
      apply(getVal("dz-island-dock-drives"), setDockDrives, parseDrives);
      apply(getVal("dz-island-dock-hidden-apps"), setHiddenDockApps, parseHiddenApps);
      apply(getVal("dz-island-dock-icon-only"), setDockIconOnly, readBool);
      apply(getVal("dz-island-start-icon"), setStartIcon, (v) => v);
      apply(getVal("dz-island-dock-adaptive"), setDockAdaptive, readBool);
      apply(getVal("dz-island-dock-win-number-enabled"), setDockWinNumberEnabled, readBool);
      apply(getVal("dz-island-dock-mixed-reorder"), setDockMixedReorder, readBool);

      apply(getVal("dz-island-temp-unit"), setTempUnitFahrenheit, (v) => v === "fahrenheit");
      apply(getVal("dz-island-scale"), setScale, parseFloat);
      apply(getVal("dz-island-low-battery-threshold"), setLowBatteryThreshold, parseInt);

      apply(getVal("dz-island-notch-mode"), setNotchMode, (v) => (v === "auto-hide" ? "smart" : v));
      apply(getVal("dz-island-dock-mode"), setDockMode, (v) => (v === "auto-hide" ? "smart" : v));

      apply(getVal("dz-island-dock-monitor-mode"), setDockMonitorMode, (v) => v as MonitorMode);
      apply(getVal("dz-island-dock-monitor-id"), setDockMonitorId, (v) => v);
      apply(getVal("dz-island-notch-monitor-mode"), setNotchMonitorMode, (v) => v as MonitorMode);
      apply(getVal("dz-island-notch-monitor-id"), setNotchMonitorId, (v) => v);

      const dockByMonVal = getVal("dz-island-dock-mode-by-monitor");
      if (dockByMonVal) {
        try { setDockModeByMonitor(JSON.parse(dockByMonVal)); } catch {}
      }
      const notchByMonVal = getVal("dz-island-notch-mode-by-monitor");
      if (notchByMonVal) {
        try { setNotchModeByMonitor(JSON.parse(notchByMonVal)); } catch {}
      }

      const savedCity = getVal("dz-island-weather-city");
      if (savedCity) {
        setCityName(savedCity);
        setCityQuery(savedCity);
      }

      apply(getVal("dz-island-theme-mode"), setThemeMode, (v) => v);
      apply(getVal("dz-island-theme-color"), setThemeColor, (v) => v);
      apply(getVal("dz-island-theme-opacity"), setThemeOpacity, parseFloat);
      apply(getVal("dz-island-theme-saturation"), setThemeSaturation, parseFloat);
      apply(getVal("dz-island-theme-brightness"), setThemeBrightness, parseFloat);
      apply(getVal("dz-island-theme-style"), setThemeStyle, (v) => v);
      apply(getVal("dz-island-theme-accent"), setThemeAccent, (v) => v);
      apply(getVal("dz-island-theme-accent-color"), setThemeAccentColor, (v) => v);

      const widgetsVal = getVal("dz-island-status-widgets");
      if (widgetsVal) {
        try {
          const parsed = JSON.parse(widgetsVal);
          if (parsed && Array.isArray(parsed.left) && Array.isArray(parsed.right)) {
            setStatusWidgets({ ...parsed, left: parsed.left.slice(0, 2), right: parsed.right.slice(0, 2) });
          }
        } catch {}
      }
    } catch (e) {
      console.error("Failed to load settings:", e);
    }
  }, []);

  // ── Initialize on mount ──
  useEffect(() => {
    loadAllSettings();

    invoke<boolean>("get_autostart")
      .then(setAutostart)
      .catch(error => setAutostartError(String(error)))
      .finally(() => setAutostartBusy(false));

    getVersion()
      .then((ver) => setAppVersion(ver))
      .catch(() => setAppVersion(""));

    invoke<boolean>("has_battery").then((present) => {
      setHasBattery(present);
      localStorage.setItem("dz-island-has-battery", String(present));
    }).catch(() => {});

    checkForUpdates(false);
  }, []);

  useEffect(() => {
    const refreshMonitors = () => {
      invoke<MonitorInfo[]>("get_monitors").then(setMonitors).catch(() => {});
    };
    refreshMonitors();
    const unlisten = listen("monitors-changed", refreshMonitors);
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  // ── Sync settings from other windows ──
  useSettingsSync({
    "dz-island-dock-mode": setDockMode,
    "dz-island-notch-mode": setNotchMode,
    "dz-island-dock-monitor-mode": (v) => setDockMonitorMode(v as MonitorMode),
    "dz-island-dock-monitor-id": setDockMonitorId,
    "dz-island-notch-monitor-mode": (v) => setNotchMonitorMode(v as MonitorMode),
    "dz-island-notch-monitor-id": setNotchMonitorId,
    "dz-island-dock-mode-by-monitor": (v) => { try { setDockModeByMonitor(JSON.parse(v)); } catch {} },
    "dz-island-notch-mode-by-monitor": (v) => { try { setNotchModeByMonitor(JSON.parse(v)); } catch {} },
    "dz-island-dock-enabled": setDockEnabled,
    "dz-island-dock-tray-enabled": (v) => setDockTray(v !== false && v !== "false"),
    "dz-island-dock-taskview-enabled": setDockTaskView,
    "dz-island-dock-show-desktop-corner": setDockShowDesktop,
    "dz-island-panel-control-center-enabled": (v) => setPanelControlCenter(v !== false && v !== "false"),
    "dz-island-panel-shelf-enabled": (v) => setPanelShelf(v !== false && v !== "false"),
    "dz-island-panel-status-enabled": (v) => setPanelStatus(v !== false && v !== "false"),
    "dz-island-panel-order": (v) => setPanelOrder(parsePanelOrder(v === null ? null : String(v))),
    "dz-island-cc-layout": (v) => setCcLayout(parseCcLayout(v === null ? null : String(v))),
    "dz-island-dock-recycle-enabled": setDockRecycle,
    "dz-island-week-start": (v) => setWeekStart(String(v)),
    "dz-island-notch-scroll-direction": (v) => setPanelScrollDirection(String(v)),
    "dz-island-dock-indicator": (v) => setDockIndicator(String(v)),
    "dz-island-dock-menu-items": (v) => setDockMenuItems(parseMenuItems(v)),
    "dz-island-dock-drives": (v) => setDockDrives(parseDrives(v)),
    "dz-island-dock-hidden-apps": (v) => setHiddenDockApps(parseHiddenApps(v)),
    "dz-island-dock-icon-only": setDockIconOnly,
    "dz-island-start-icon": setStartIcon,
    "dz-island-dock-adaptive": setDockAdaptive,
    "dz-island-dock-win-number-enabled": setDockWinNumberEnabled,
    "dz-island-dock-preview-enabled": setDockPreviewEnabled,
    "dz-island-dock-attention-enabled": (v) => setDockAttentionEnabled(v !== false && v !== "false"),
    "dz-island-dock-console-windows": setDockConsoleWindows,
    "dz-island-dock-search-enabled": setDockSearchEnabled,
    "dz-island-dock-search-provider": (v) => setDockSearchProvider(String(v)),
    "dz-island-dock-search-shortcut": (v) => setDockSearchShortcut(String(v)),
    "dz-island-dock-calendar-enabled": setDockCalendarEnabled,
    "dz-island-dock-mixed-reorder": setDockMixedReorder,
    "dz-island-weather-enabled": setWeatherEnabled,
    "dz-island-calendar-enabled": setCalendarEnabled,
    "dz-island-timer-enabled": setTimerEnabled,
    "dz-island-timer-sound-enabled": setTimerSoundEnabled,
    "dz-island-notch-timer-progress": setNotchTimerProgress,
    "dz-island-stopwatch-enabled": setStopwatchEnabled,
    "dz-island-dual-clock-enabled": setDualClockEnabled,
    "dz-island-dual-clock-zone": (v) => setDualClockZone(String(v)),
    "dz-island-dual-clock-label": (v) => setDualClockLabel(String(v)),
    "dz-island-music-mode-enabled": setMusicModeEnabled,
    "dz-island-music-compact-notch": setMusicCompactNotch,
    "dz-island-notch-scroll-volume": setNotchScrollVolume,
    "dz-island-agent-api": setAgentApi,
    "dz-island-shelf-persist": setShelfPersist,
    "dz-island-notch-remember-mode": setRememberMode,
    "dz-island-media-ambience-enabled": setMediaAmbienceEnabled,
    "dz-island-media-compact-glow-enabled": setMediaCompactGlowEnabled,
    "dz-island-media-artwork-theme": setMediaArtworkThemeEnabled,
    "dz-island-media-layout": setMediaLayout,
    "dz-island-corners-enabled": setCornersEnabled,
    "dz-island-show-update-indicator": setShowUpdateIndicator,
    "dz-island-time-format-24h": setTimeFormat24h,
    "dz-island-legacy-mode": setLegacyMode,
    "dz-island-ram-saver": (v) => setRamSaver(v === true || v === "true"),
    "dz-island-ram-ultra": (v) => setRamUltra(v === true || v === "true"),
    "dz-island-low-battery-threshold": setLowBatteryThreshold,
    "dz-island-scale": setScale,
    "dz-island-temp-unit": (v) => setTempUnitFahrenheit(v === "fahrenheit"),
    "dz-island-auto-update": setAutoUpdate,
    "dz-island-update-channel": (v) => setPrereleaseChannel(v === "prerelease"),
    "dz-island-volume-overlay-enabled": setVolumeOverlayEnabled,
    "dz-island-volume-edge-enabled": setVolumeEdgeEnabled,
    "dz-island-brightness-overlay-enabled": setBrightnessOverlayEnabled,
    "dz-island-brightness-edge-enabled": setBrightnessEdgeEnabled,
    "dz-island-theme-mode": setThemeMode,
    "dz-island-theme-color": setThemeColor,
    "dz-island-theme-opacity": setThemeOpacity,
    "dz-island-theme-saturation": setThemeSaturation,
    "dz-island-theme-brightness": setThemeBrightness,
    "dz-island-theme-style": (v) => setThemeStyle(String(v)),
    "dz-island-theme-accent": (v) => setThemeAccent(String(v)),
    "dz-island-theme-accent-color": (v) => setThemeAccentColor(String(v)),
    "dz-island-weather-city": (v) => {
      setCityName(v || "");
      setCityQuery(v || "");
    },
  });

  // ── Listen for system accent changes (adaptive theme) ──
  useEffect(() => {
    const unlisten = listen<string>("system-accent-changed", (event) => {
      const mode = localStorage.getItem("dz-island-theme-mode") || "dark";
      if (mode === "adaptive") {
        try {
          const hsl = hexToHsl(event.payload);
          setThemeSaturation(hsl.s / 100);
          setThemeBrightness(hsl.l / 100);
        } catch (e) {
          console.error("Failed to parse system accent color change HSL:", e);
        }
      }
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  // ── City search debounce ──
  useEffect(() => {
    if (cityQuery.trim().length < 2 || cityQuery === cityName) {
      setCitySearchResults([]);
      setShowCityDropdown(false);
      return;
    }

    const timeout = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=5&language=en&format=json`
        );
        const data = await res.json();
        if (data.results && data.results.length > 0) {
          setCitySearchResults(
            data.results.map((r: any) => ({
              name: r.name,
              country: r.country || "",
              latitude: r.latitude,
              longitude: r.longitude,
            }))
          );
          setShowCityDropdown(true);
        } else {
          setCitySearchResults([]);
        }
      } catch {
        setCitySearchResults([]);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [cityQuery, cityName]);

  // ── Update checker ──
  const checkForUpdates = async (manual = true) => {
    setUpdateStatus("checking");
    try {
      const result = await invoke<UpdateCheckResult>("check_for_updates", { force: manual });
      if (result.available) {
        setUpdateStatus("available");
        setUpdateVersion(result.version ?? "");
      } else {
        setUpdateStatus("uptodate");
      }
    } catch (e) {
      console.error("Updater error:", e);
      setUpdateStatus("error");
    }
  };

  const installUpdate = async () => {
    try {
      setUpdateStatus("downloading");
      await invoke("install_update");
      setUpdateStatus("idle");
    } catch (e) {
      console.error(e);
      setUpdateStatus("error");
    }
  };

  // Reflect install progress triggered from any window (including auto-update).
  useEffect(() => {
    const unlisten = listen<{ status: string; progress?: number }>("auto-update-status", (event) => {
      switch (event.payload.status) {
        case "downloading":
          setUpdateStatus("downloading");
          break;
        case "installing":
          setUpdateStatus("installing");
          break;
        case "done":
          setUpdateStatus((prev) => (prev === "downloading" || prev === "installing" ? "idle" : prev));
          break;
        case "error":
          setUpdateStatus("error");
          break;
      }
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  // ── Autostart ──
  const toggleAutostart = async () => {
    if (autostartLock.current || autostartBusy) return;
    autostartLock.current = true;
    setAutostartBusy(true);
    setAutostartError('');
    try {
      const next = !(await invoke<boolean>("get_autostart"));
      setAutostart(await invoke<boolean>("set_autostart", { enabled: next }));
    } catch (error) {
      setAutostartError(String(error));
      await invoke<boolean>("get_autostart").then(setAutostart).catch(() => {});
    } finally {
      autostartLock.current = false;
      setAutostartBusy(false);
    }
  };

  // ── Simple boolean toggles ──
  const toggleWeather = () => {
    const next = !weatherEnabled;
    setWeatherEnabled(next);
    saveSetting("dz-island-weather-enabled", String(next));
  };

  const toggleCalendar = () => {
    const next = !calendarEnabled;
    setCalendarEnabled(next);
    saveSetting("dz-island-calendar-enabled", String(next));
  };

  const toggleTimerEnabled = () => {
    const next = !timerEnabled;
    setTimerEnabled(next);
    saveSetting("dz-island-timer-enabled", String(next));
  };

  const toggleTimerSound = () => {
    const next = !timerSoundEnabled;
    setTimerSoundEnabled(next);
    saveSetting("dz-island-timer-sound-enabled", String(next));
  };

  const toggleNotchTimerProgress = () => {
    const next = !notchTimerProgress;
    setNotchTimerProgress(next);
    saveSetting("dz-island-notch-timer-progress", String(next));
  };

  const toggleStopwatchEnabled = () => {
    const next = !stopwatchEnabled;
    setStopwatchEnabled(next);
    saveSetting("dz-island-stopwatch-enabled", String(next));
  };

  const toggleDualClock = () => {
    const next = !dualClockEnabled;
    setDualClockEnabled(next);
    saveSetting("dz-island-dual-clock-enabled", String(next));
  };

  const selectDualClockZone = ({ label, zone }: { label: string; zone: string }) => {
    setDualClockZone(zone);
    setDualClockLabel(label);
    saveSetting("dz-island-dual-clock-zone", zone);
    saveSetting("dz-island-dual-clock-label", label);
  };

  const toggleMusicMode = () => {
    const next = !musicModeEnabled;
    setMusicModeEnabled(next);
    saveSetting("dz-island-music-mode-enabled", String(next));
  };

  const toggleMusicCompactNotch = () => {
    const next = !musicCompactNotch;
    setMusicCompactNotch(next);
    saveSetting("dz-island-music-compact-notch", String(next));
  };

  const toggleAgentApi = () => {
    const next = !agentApi;
    setAgentApi(next);
    saveSetting("dz-island-agent-api", String(next));
  };

  const toggleNotchScrollVolume = () => {
    const next = !notchScrollVolume;
    setNotchScrollVolume(next);
    saveSetting("dz-island-notch-scroll-volume", String(next));
  };

  const toggleRememberMode = () => {
    const next = !rememberMode;
    setRememberMode(next);
    saveSetting("dz-island-notch-remember-mode", String(next));
  };

  const toggleShelfPersist = () => {
    const next = !shelfPersist;
    setShelfPersist(next);
    saveSetting("dz-island-shelf-persist", String(next));
  };

  const toggleMediaLayout = (layout: "classic" | "compact") => {
    setMediaLayout(layout);
    saveSetting("dz-island-media-layout", layout);
  };

  const toggleVolumeOverlay = () => {
    const next = !volumeOverlayEnabled;
    setVolumeOverlayEnabled(next);
    saveSetting("dz-island-volume-overlay-enabled", String(next));
  };

  const toggleVolumeEdge = () => {
    const next = !volumeEdgeEnabled;
    setVolumeEdgeEnabled(next);
    saveSetting("dz-island-volume-edge-enabled", String(next));
  };

  const toggleBrightnessOverlay = () => {
    const next = !brightnessOverlayEnabled;
    setBrightnessOverlayEnabled(next);
    saveSetting("dz-island-brightness-overlay-enabled", String(next));
  };

  const toggleBrightnessEdge = () => {
    const next = !brightnessEdgeEnabled;
    setBrightnessEdgeEnabled(next);
    saveSetting("dz-island-brightness-edge-enabled", String(next));
  };

  const toggleAmbience = () => {
    const next = !mediaAmbienceEnabled;
    setMediaAmbienceEnabled(next);
    saveSetting("dz-island-media-ambience-enabled", String(next));
  };

  const toggleCompactGlow = () => {
    const next = !mediaCompactGlowEnabled;
    setMediaCompactGlowEnabled(next);
    saveSetting("dz-island-media-compact-glow-enabled", String(next));
  };

  const toggleArtworkTheme = () => {
    const next = !mediaArtworkThemeEnabled;
    setMediaArtworkThemeEnabled(next);
    saveSetting("dz-island-media-artwork-theme", String(next));
  };

  const toggleCorners = () => {
    const next = !cornersEnabled;
    setCornersEnabled(next);
    saveSetting("dz-island-corners-enabled", String(next));
  };

  const toggleUpdateIndicator = () => {
    const next = !showUpdateIndicator;
    setShowUpdateIndicator(next);
    saveSetting("dz-island-show-update-indicator", String(next));
  };

  const toggleTimeFormat24h = () => {
    const next = !timeFormat24h;
    setTimeFormat24h(next);
    saveSetting("dz-island-time-format-24h", String(next));
  };

  const toggleLegacyMode = () => {
    const next = !legacyMode;
    setLegacyMode(next);
    saveSetting("dz-island-legacy-mode", String(next));
  };

  const toggleRamSaver = () => {
    const next = !ramSaver;
    setRamSaver(next);
    saveSetting("dz-island-ram-saver", String(next));
  };

  const toggleRamUltra = () => {
    const next = !ramUltra;
    setRamUltra(next);
    saveSetting("dz-island-ram-ultra", String(next));
  };

  const toggleTempUnit = () => {
    const next = !tempUnitFahrenheit;
    setTempUnitFahrenheit(next);
    saveSetting("dz-island-temp-unit", next ? "fahrenheit" : "celsius");
  };

  const toggleDock = () => {
    const next = !dockEnabled;
    setDockEnabled(next);
    saveSetting("dz-island-dock-enabled", String(next));
  };

  const toggleDockPreview = () => {
    const next = !dockPreviewEnabled;
    setDockPreviewEnabled(next);
    saveSetting("dz-island-dock-preview-enabled", String(next));
  };

  const toggleDockConsoleWindows = () => {
    const next = !dockConsoleWindows;
    setDockConsoleWindows(next);
    saveSetting("dz-island-dock-console-windows", String(next));
  };

  const toggleDockAttention = () => {
    const next = !dockAttentionEnabled;
    setDockAttentionEnabled(next);
    saveSetting("dz-island-dock-attention-enabled", String(next));
  };

  const handleDockSearchProviderChange = (provider: string) => {
    setDockSearchProvider(provider);
    saveSetting("dz-island-dock-search-provider", provider);
  };

  const handleDockSearchShortcutChange = (shortcut: string) => {
    setDockSearchShortcut(shortcut);
    saveSetting("dz-island-dock-search-shortcut", shortcut);
  };

  const toggleDockSearch = () => {
    const next = !dockSearchEnabled;
    setDockSearchEnabled(next);
    saveSetting("dz-island-dock-search-enabled", String(next));
  };

  const toggleDockTray = () => {
    const next = !dockTray;
    setDockTray(next);
    saveSetting("dz-island-dock-tray-enabled", String(next));
  };

  const toggleDockShowDesktop = () => {
    const next = !dockShowDesktop;
    setDockShowDesktop(next);
    saveSetting("dz-island-dock-show-desktop-corner", String(next));
  };

  const togglePanelControlCenter = () => {
    const next = !panelControlCenter;
    setPanelControlCenter(next);
    saveSetting("dz-island-panel-control-center-enabled", String(next));
  };

  const reorderPanels = (order: PanelId[]) => {
    setPanelOrder(order);
    saveSetting("dz-island-panel-order", JSON.stringify(order));
  };

  const changeCcLayout = (next: CcLayout) => {
    setCcLayout(next);
    saveSetting("dz-island-cc-layout", JSON.stringify(next));
  };

  const resetCcLayout = () => {
    setCcLayout({});
    localStorage.removeItem("dz-island-cc-layout");
    invoke("save_setting", { key: "dz-island-cc-layout", value: null }).catch(() => {});
  };

  const resetPanelOrder = () => {
    setPanelOrder(null);
    localStorage.removeItem("dz-island-panel-order");
    invoke("save_setting", { key: "dz-island-panel-order", value: null }).catch(() => {});
  };

  const togglePanelStatus = () => {
    const next = !panelStatus;
    setPanelStatus(next);
    saveSetting("dz-island-panel-status-enabled", String(next));
  };

  const togglePanelShelf = () => {
    const next = !panelShelf;
    setPanelShelf(next);
    saveSetting("dz-island-panel-shelf-enabled", String(next));
  };

  const toggleDockTaskView = () => {
    const next = !dockTaskView;
    setDockTaskView(next);
    saveSetting("dz-island-dock-taskview-enabled", String(next));
  };

  const toggleDockRecycle = () => {
    const next = !dockRecycle;
    setDockRecycle(next);
    saveSetting("dz-island-dock-recycle-enabled", String(next));
  };

  const toggleDockDrive = (letter: string) => {
    const next = dockDrives.includes(letter) ? dockDrives.filter((d) => d !== letter) : [...dockDrives, letter].sort();
    setDockDrives(next);
    saveSetting("dz-island-dock-drives", JSON.stringify(next));
  };

  const toggleDockMenuItem = (id: string) => {
    const next = dockMenuItems.includes(id) ? dockMenuItems.filter((x) => x !== id) : DOCK_MENU_IDS.filter((x) => x === id || dockMenuItems.includes(x));
    setDockMenuItems(next);
    saveSetting("dz-island-dock-menu-items", JSON.stringify(next));
  };

  const changeDockIndicator = (value: string) => {
    setDockIndicator(value);
    saveSetting("dz-island-dock-indicator", value);
  };

  const changePanelScrollDirection = (value: string) => {
    setPanelScrollDirection(value);
    saveSetting("dz-island-notch-scroll-direction", value);
  };

  const changeWeekStart = (value: string) => {
    setWeekStart(value);
    saveSetting("dz-island-week-start", value);
  };

  const restoreHiddenDockApp = (id: string) => {
    const next = hiddenDockApps.filter((h) => h.id !== id);
    setHiddenDockApps(next);
    saveSetting("dz-island-dock-hidden-apps", JSON.stringify(next));
  };

  const toggleDockCalendar = () => {
    const next = !dockCalendarEnabled;
    setDockCalendarEnabled(next);
    saveSetting("dz-island-dock-calendar-enabled", String(next));
  };

  const toggleDockMixedReorder = () => {
    const next = !dockMixedReorder;
    setDockMixedReorder(next);
    saveSetting("dz-island-dock-mixed-reorder", String(next));
  };

  const toggleDockIconOnly = () => {
    const next = !dockIconOnly;
    setDockIconOnly(next);
    saveSetting("dz-island-dock-icon-only", String(next));
  };

  const handleStartIconChange = (icon: string) => {
    setStartIcon(icon);
    saveSetting("dz-island-start-icon", icon);
  };

  const toggleDockAdaptive = () => {
    const next = !dockAdaptive;
    setDockAdaptive(next);
    saveSetting("dz-island-dock-adaptive", String(next));
  };

  const toggleDockWinNumber = () => {
    const next = !dockWinNumberEnabled;
    setDockWinNumberEnabled(next);
    saveSetting("dz-island-dock-win-number-enabled", String(next));
  };

  const toggleAutoUpdate = () => {
    const next = !autoUpdate;
    setAutoUpdate(next);
    saveSetting("dz-island-auto-update", String(next));
  };

  const togglePrereleaseChannel = async () => {
    const next = !prereleaseChannel;
    const value = next ? "prerelease" : "stable";
    setPrereleaseChannel(next);
    localStorage.setItem("dz-island-update-channel", value);
    await invoke("save_setting", { key: "dz-island-update-channel", value }).catch(console.error);
    checkForUpdates();
  };

  // ── Value setters ──
  const setDockModeValue = (newMode: string) => {
    setDockMode(newMode);
    saveSetting("dz-island-dock-mode", newMode);
  };

  const setNotchModeValue = (newMode: string) => {
    setNotchMode(newMode);
    saveSetting("dz-island-notch-mode", newMode);
  };

  const setDockMonitorModeValue = (mode: MonitorMode) => {
    setDockMonitorMode(mode);
    saveSetting("dz-island-dock-monitor-mode", mode);
  };

  const setDockMonitorIdValue = (id: string) => {
    setDockMonitorId(id);
    saveSetting("dz-island-dock-monitor-id", id);
  };

  const setNotchMonitorModeValue = (mode: MonitorMode) => {
    setNotchMonitorMode(mode);
    saveSetting("dz-island-notch-monitor-mode", mode);
  };

  const setNotchMonitorIdValue = (id: string) => {
    setNotchMonitorId(id);
    saveSetting("dz-island-notch-monitor-id", id);
  };

  const setDockModeForMonitor = (monitorId: string, mode: string | null) => {
    setDockModeByMonitor((prev) => {
      const next = { ...prev };
      if (mode === null) delete next[monitorId]; else next[monitorId] = mode;
      saveSetting("dz-island-dock-mode-by-monitor", JSON.stringify(next));
      return next;
    });
  };

  const replaceDockModesByMonitor = (next: Record<string, string>) => {
    setDockModeByMonitor(next);
    saveSetting("dz-island-dock-mode-by-monitor", JSON.stringify(next));
  };

  const replaceNotchModesByMonitor = (next: Record<string, string>) => {
    setNotchModeByMonitor(next);
    saveSetting("dz-island-notch-mode-by-monitor", JSON.stringify(next));
  };

  const setNotchModeForMonitor = (monitorId: string, mode: string | null) => {
    setNotchModeByMonitor((prev) => {
      const next = { ...prev };
      if (mode === null) delete next[monitorId]; else next[monitorId] = mode;
      saveSetting("dz-island-notch-mode-by-monitor", JSON.stringify(next));
      return next;
    });
  };

  const handleThresholdChange = (val: number) => {
    setLowBatteryThreshold(val);
    saveSetting("dz-island-low-battery-threshold", val.toString());
  };

  const handleScaleChange = (val: number) => {
    setScale(val);
    saveSetting("dz-island-scale", val.toString());
  };

  const handleWidgetsChange = (config: WidgetConfig) => {
    setStatusWidgets(config);
    saveSetting("dz-island-status-widgets", JSON.stringify(config));
  };

  // ── Theme handlers ──
  const handleThemeModeChange = async (mode: string) => {
    setThemeMode(mode);
    saveSetting("dz-island-theme-mode", mode);

    if (mode === "adaptive") {
      try {
        const accentHex = await invoke<string>("get_system_accent_color");
        const hsl = hexToHsl(accentHex);
        setThemeSaturation(hsl.s / 100);
        saveSetting("dz-island-theme-saturation", String(hsl.s / 100));
        setThemeBrightness(hsl.l / 100);
        saveSetting("dz-island-theme-brightness", String(hsl.l / 100));
      } catch (e) {
        console.error("Failed to parse adaptive accent HSL:", e);
      }
    }
  };

  const handleThemeColorChange = (color: string) => {
    setThemeColor(color);
    saveSetting("dz-island-theme-color", color);

    try {
      const hsl = hexToHsl(color);
      setThemeSaturation(hsl.s / 100);
      saveSetting("dz-island-theme-saturation", String(hsl.s / 100));
      setThemeBrightness(hsl.l / 100);
      saveSetting("dz-island-theme-brightness", String(hsl.l / 100));
    } catch (e) {
      console.error("Failed to parse custom color HSL:", e);
    }
  };

  const handleOpacityChange = (value: number) => {
    setThemeOpacity(value);
    saveSetting("dz-island-theme-opacity", String(value));
  };

  const handleSaturationChange = (value: number) => {
    setThemeSaturation(value);
    saveSetting("dz-island-theme-saturation", String(value));
  };

  const handleBrightnessChange = (value: number) => {
    setThemeBrightness(value);
    saveSetting("dz-island-theme-brightness", String(value));
  };

  const handleThemeStyleChange = (style: string) => {
    setThemeStyle(style);
    saveSetting("dz-island-theme-style", style);
    // Each style is tuned for an opacity; the slider can still change it afterwards.
    const opacity = STYLE_OPACITY[style];
    if (opacity !== undefined) {
      setThemeOpacity(opacity);
      saveSetting("dz-island-theme-opacity", String(opacity));
    }
  };

  const handleAccentChange = (accent: string) => {
    setThemeAccent(accent);
    saveSetting("dz-island-theme-accent", accent);
  };

  const handleAccentColorChange = (color: string) => {
    setThemeAccentColor(color);
    saveSetting("dz-island-theme-accent-color", color);
  };

  const applyThemePreset = (preset: ThemePreset) => {
    setThemeMode("custom");
    setThemeColor(preset.color);
    setThemeSaturation(preset.saturation);
    setThemeBrightness(preset.brightness);
    setThemeAccent("custom");
    setThemeAccentColor(preset.accent);
    saveSetting("dz-island-theme-mode", "custom");
    saveSetting("dz-island-theme-color", preset.color);
    saveSetting("dz-island-theme-saturation", String(preset.saturation));
    saveSetting("dz-island-theme-brightness", String(preset.brightness));
    saveSetting("dz-island-theme-accent", "custom");
    saveSetting("dz-island-theme-accent-color", preset.accent);
  };

  // ── City search ──
  const selectCity = async (city: {
    name: string;
    country: string;
    latitude: number;
    longitude: number;
  }) => {
    setCityName(city.name);
    setCityQuery(city.name);
    setShowCityDropdown(false);
    setCitySearchResults([]);
    localStorage.setItem("dz-island-weather-city", city.name);
    localStorage.setItem("dz-island-weather-lat", city.latitude.toString());
    localStorage.setItem("dz-island-weather-lon", city.longitude.toString());
    await invoke("save_setting", { key: "dz-island-weather-lat", value: city.latitude.toString() }).catch(() => {});
    await invoke("save_setting", { key: "dz-island-weather-lon", value: city.longitude.toString() }).catch(() => {});
    await invoke("save_setting", { key: "dz-island-weather-city", value: city.name }).catch(() => {});
    emit("weather-refresh", { lat: city.latitude, lon: city.longitude, city: city.name });
  };

  const handleCityClear = async () => {
    setCityName("");
    setCityQuery("");
    setShowCityDropdown(false);
    setCitySearchResults([]);
    localStorage.removeItem("dz-island-weather-city");
    localStorage.removeItem("dz-island-weather-lat");
    localStorage.removeItem("dz-island-weather-lon");
    await invoke("save_setting", { key: "dz-island-weather-lat", value: null }).catch(() => {});
    await invoke("save_setting", { key: "dz-island-weather-lon", value: null }).catch(() => {});
    await invoke("save_setting", { key: "dz-island-weather-city", value: null }).catch(() => {});
    emit("weather-refresh", true);
  };

  // ── Export / Import ──
  const handleExportSettings = async () => {
    setExportStatus("exporting");
    try {
      const saved = await invoke<boolean>("export_settings_dialog");
      if (saved) {
        setExportStatus("success");
        setTimeout(() => setExportStatus("idle"), 2000);
      } else {
        setExportStatus("idle");
      }
    } catch (e) {
      console.error("Export failed:", e);
      setExportStatus("error");
      setTimeout(() => setExportStatus("idle"), 3000);
    }
  };

  const handleImportSettings = async () => {
    setImportStatus("importing");
    try {
      const imported = await invoke<boolean>("import_settings_dialog");
      if (imported) {
        await loadAllSettings();
        setImportStatus("success");
        setTimeout(() => setImportStatus("idle"), 2000);
      } else {
        setImportStatus("idle");
      }
    } catch (e) {
      console.error("Import failed:", e);
      setImportStatus("error");
      setTimeout(() => setImportStatus("idle"), 3000);
    }
  };

  const handleResetSettings = async () => {
    if (resetStatus === "idle") {
      setResetStatus("confirm");
      setTimeout(() => setResetStatus((s) => (s === "confirm" ? "idle" : s)), 4000);
      return;
    }
    if (resetStatus !== "confirm") return;

    setResetStatus("resetting");
    try {
      await invoke("reset_settings");
      localStorage.clear();
      await invoke("restart_dz_island");
    } catch (e) {
      console.error("Reset failed:", e);
      setResetStatus("idle");
    }
  };

  const handleUninstallDzIsland = async () => {
    if (uninstallStatus === "idle" || uninstallStatus === "error") {
      setUninstallStatus("confirm");
      setTimeout(() => setUninstallStatus((s) => (s === "confirm" ? "idle" : s)), 4000);
      return;
    }
    if (uninstallStatus !== "confirm") return;

    setUninstallStatus("uninstalling");
    try {
      await invoke("uninstall_dz_island");
    } catch (e) {
      console.error("Uninstall failed:", e);
      setUninstallError(typeof e === "string" ? e : String((e as Error)?.message ?? e));
      setUninstallStatus("error");
      setTimeout(() => setUninstallStatus((s) => (s === "error" ? "idle" : s)), 12000);
    }
  };

  return {
    // System
    autostart,
    autostartBusy,
    autostartError,
    toggleAutostart,
    autoUpdate,
    toggleAutoUpdate,
    prereleaseChannel,
    togglePrereleaseChannel,
    lowBatteryThreshold,
    handleThresholdChange,
    timeFormat24h,
    toggleTimeFormat24h,
    legacyMode,
    toggleLegacyMode,
    showUpdateIndicator,
    toggleUpdateIndicator,
    ramSaver,
    toggleRamSaver,
    ramUltra,
    toggleRamUltra,
    scale,
    handleScaleChange,
    cornersEnabled,
    toggleCorners,

    // Theme
    themeMode,
    handleThemeModeChange,
    themeColor,
    handleThemeColorChange,
    themeOpacity,
    handleOpacityChange,
    themeSaturation,
    handleSaturationChange,
    themeBrightness,
    handleBrightnessChange,
    themeStyle,
    handleThemeStyleChange,
    themeAccent,
    handleAccentChange,
    themeAccentColor,
    handleAccentColorChange,
    applyThemePreset,

    // Notch
    notchMode,
    setNotchModeValue,
    calendarEnabled,
    toggleCalendar,
    timerEnabled,
    toggleTimerEnabled,
    timerSoundEnabled,
    toggleTimerSound,
    notchTimerProgress,
    toggleNotchTimerProgress,
    stopwatchEnabled,
    toggleStopwatchEnabled,
    dualClockEnabled,
    toggleDualClock,
    dualClockZone,
    dualClockLabel,
    selectDualClockZone,
    musicModeEnabled,
    toggleMusicMode,
    musicCompactNotch,
    toggleMusicCompactNotch,
    agentApi,
    toggleAgentApi,
    notchScrollVolume,
    toggleNotchScrollVolume,
    shelfPersist,
    toggleShelfPersist,
    rememberMode,
    toggleRememberMode,
    mediaLayout,
    toggleMediaLayout,
    mediaAmbienceEnabled,
    toggleAmbience,
    mediaCompactGlowEnabled,
    toggleCompactGlow,
    mediaArtworkThemeEnabled,
    toggleArtworkTheme,

    // Weather
    weatherEnabled,
    toggleWeather,
    tempUnitFahrenheit,
    toggleTempUnit,
    cityName,
    cityQuery,
    setCityQuery,
    citySearchResults,
    showCityDropdown,
    setShowCityDropdown,
    selectCity,
    handleCityClear,

    // Widgets
    statusWidgets,
    handleWidgetsChange,
    hasBattery,

    // Dock
    dockEnabled,
    toggleDock,
    dockMode,
    setDockModeValue,
    dockPreviewEnabled,
    toggleDockPreview,
    dockAttentionEnabled,
    toggleDockAttention,
    dockConsoleWindows,
    toggleDockConsoleWindows,
    dockSearchEnabled,
    toggleDockSearch,
    dockSearchProvider,
    handleDockSearchProviderChange,
    dockSearchShortcut,
    handleDockSearchShortcutChange,
    dockCalendarEnabled,
    toggleDockCalendar,
    dockTray,
    toggleDockTray,
    dockTaskView,
    toggleDockTaskView,
    dockShowDesktop,
    toggleDockShowDesktop,
    panelControlCenter,
    togglePanelControlCenter,
    panelShelf,
    togglePanelShelf,
    panelStatus,
    togglePanelStatus,
    panelOrder,
    reorderPanels,
    resetPanelOrder,
    ccLayout,
    changeCcLayout,
    resetCcLayout,
    dockRecycle,
    toggleDockRecycle,
    dockDrives,
    toggleDockDrive,
    weekStart,
    changeWeekStart,
    panelScrollDirection,
    changePanelScrollDirection,
    dockIndicator,
    changeDockIndicator,
    dockMenuItems,
    toggleDockMenuItem,
    hiddenDockApps,
    restoreHiddenDockApp,
    dockIconOnly,
    toggleDockIconOnly,
    startIcon,
    handleStartIconChange,
    dockAdaptive,
    toggleDockAdaptive,
    dockWinNumberEnabled,
    toggleDockWinNumber,
    dockMixedReorder,
    toggleDockMixedReorder,

    monitors,
    dockMonitorMode,
    setDockMonitorModeValue,
    dockMonitorId,
    setDockMonitorIdValue,
    notchMonitorMode,
    setNotchMonitorModeValue,
    notchMonitorId,
    setNotchMonitorIdValue,
    dockModeByMonitor,
    setDockModeForMonitor,
    replaceDockModesByMonitor,
    notchModeByMonitor,
    setNotchModeForMonitor,
    replaceNotchModesByMonitor,

    // Overlays
    volumeOverlayEnabled,
    toggleVolumeOverlay,
    volumeEdgeEnabled,
    toggleVolumeEdge,
    brightnessOverlayEnabled,
    toggleBrightnessOverlay,
    brightnessEdgeEnabled,
    toggleBrightnessEdge,

    // Updates
    updateStatus,
    updateVersion,
    appVersion,
    checkForUpdates,
    installUpdate,

    exportStatus,
    importStatus,
    handleExportSettings,
    handleImportSettings,
    resetStatus,
    handleResetSettings,
    uninstallStatus,
    uninstallError,
    handleUninstallDzIsland,

    // Utilities
    restartDzIsland: () => invoke("restart_dz_island"),
    quitDzIsland: () => invoke("quit_dz_island"),
  };
}
