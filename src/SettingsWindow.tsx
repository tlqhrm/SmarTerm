import { useEffect, useMemo, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import SettingsModal from "./components/SettingsModal";
import {
  type AppConfig,
  AppConfigContext,
  loadConfig,
  saveConfig,
  getPalette,
} from "./lib/config";
import { I18nContext, getMessages } from "./lib/i18n";

export default function SettingsWindow() {
  const [config, setConfigState] = useState<AppConfig>(loadConfig);
  const palette = useMemo(() => getPalette(config), [config]);

  const i18nCtx = useMemo(() => ({
    locale: config.locale,
    messages: getMessages(config.locale),
  }), [config.locale]);

  const configCtx = useMemo(() => ({
    config,
    palette,
    setConfig: (cfg: AppConfig) => {
      setConfigState(cfg);
      saveConfig(cfg);
      emit("config-changed", cfg);
    },
  }), [config, palette]);

  // Set window title based on locale
  useEffect(() => {
    const title = getMessages(config.locale)["settings.title"];
    getCurrentWindow().setTitle(title);
  }, [config.locale]);

  const handleClose = () => {
    getCurrentWindow().close();
  };

  return (
    <I18nContext.Provider value={i18nCtx}>
      <AppConfigContext.Provider value={configCtx}>
        <div
          style={{
            width: "100vw",
            height: "100vh",
            background: palette.base,
            color: palette.text,
            overflow: "hidden",
            boxSizing: "border-box",
          }}
        >
          <SettingsModal
            onClose={handleClose}
            onProfilesChange={(profiles) => {
              emit("profiles-changed", profiles);
            }}
          />
        </div>
      </AppConfigContext.Provider>
    </I18nContext.Provider>
  );
}
