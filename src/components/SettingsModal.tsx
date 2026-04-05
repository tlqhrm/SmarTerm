import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAppConfig, type AppConfig, type TerminalColors, DEFAULT_FONT, DEFAULT_LOCALE, getUsedFonts, addUsedFont } from "../lib/config";
import { type ThemeName, themes } from "../lib/theme";
import { useI18n, type Locale, type MessageKey, resolveLocale } from "../lib/i18n";
import {
  type Profile,
  loadProfiles,
  saveProfiles,
  generateProfileId,
} from "../lib/profiles";

interface SettingsModalProps {
  onClose: () => void;
  onProfilesChange?: (profiles: Profile[]) => void;
}

type SettingsSection = "appearance" | "font" | "general" | "profiles";

const NAV_ITEMS: { id: SettingsSection; icon: string; key: MessageKey }[] = [
  { id: "appearance", icon: "◑", key: "settings.nav.appearance" },
  { id: "font", icon: "A", key: "settings.nav.font" },
  { id: "general", icon: "⚙", key: "settings.nav.general" },
  { id: "profiles", icon: "⊞", key: "settings.nav.profiles" },
];

const THEME_KEYS: { name: ThemeName; key: "settings.themeMocha" | "settings.themeMacchiato" | "settings.themeFrappe" | "settings.themeLatte" }[] = [
  { name: "mocha", key: "settings.themeMocha" },
  { name: "macchiato", key: "settings.themeMacchiato" },
  { name: "frappe", key: "settings.themeFrappe" },
  { name: "latte", key: "settings.themeLatte" },
];

const LOCALE_OPTIONS: { value: Locale; label: string | null }[] = [
  { value: "system", label: null },
  { value: "en", label: "English" },
  { value: "ko", label: "한국어" },
];

export default function SettingsModal({ onClose, onProfilesChange }: SettingsModalProps) {
  const { config, palette, setConfig } = useAppConfig();
  const { t } = useI18n();
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [draft, setDraft] = useState<AppConfig>({ ...config, font: { ...config.font } });
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [fontsLoading, setFontsLoading] = useState(true);
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);

  useEffect(() => {
    // Try cached list first (non-blocking)
    invoke<string[]>("list_monospace_fonts")
      .then((fonts) => {
        if (fonts.length > 0) {
          setSystemFonts(fonts);
          setFontsLoading(false);
        }
      })
      .catch(() => {});

    // Listen for background font enumeration completion
    const unlisten = listen<string[]>("fonts-loaded", (event) => {
      setSystemFonts(event.payload);
      setFontsLoading(false);
    });
    return () => { unlisten.then((fn) => fn()); };
  }, []);

  const draftPalette = themes[draft.theme];
  const draftColors: TerminalColors = draft.terminalColors ?? {};

  const setColor = (key: keyof TerminalColors, value: string) => {
    setDraft({ ...draft, terminalColors: { ...draftColors, [key]: value } });
  };
  const clearColors = () => {
    const { terminalColors: _, ...rest } = draft;
    setDraft(rest as AppConfig);
  };

  const handleSave = () => {
    addUsedFont(draft.font.family);
    setConfig(draft);
    onClose();
  };

  const resetAppearance = () => {
    const { terminalColors: _, ...rest } = draft;
    setDraft({ ...(rest as AppConfig), theme: "mocha" });
  };
  const resetFont = () => {
    setDraft({ ...draft, font: { ...DEFAULT_FONT } });
  };
  const resetGeneral = () => {
    setDraft({ ...draft, locale: DEFAULT_LOCALE });
  };

  return (
    <div style={{ display: "flex", height: "100%", overflow: "hidden" }}>
      {/* ── LNB Sidebar ──────────────────────────────────────── */}
      <nav
        style={{
          width: 160,
          flexShrink: 0,
          background: palette.mantle,
          borderRight: `1px solid ${palette.surface0}`,
          display: "flex",
          flexDirection: "column",
          padding: "12px 0",
          gap: 2,
        }}
      >
        {NAV_ITEMS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setSection(item.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 16px",
                margin: "0 8px",
                borderRadius: 6,
                border: "none",
                background: active ? palette.surface0 : "transparent",
                color: active ? palette.text : palette.subtext0,
                fontSize: 13,
                fontWeight: active ? 600 : 400,
                cursor: "pointer",
                textAlign: "left",
                transition: "background 0.15s, color 0.15s",
              }}
              onMouseEnter={(e) => {
                if (!active) (e.currentTarget.style.background = palette.surface0 + "80");
              }}
              onMouseLeave={(e) => {
                if (!active) (e.currentTarget.style.background = "transparent");
              }}
            >
              <span style={{ fontSize: 14, width: 18, textAlign: "center", opacity: 0.8 }}>
                {item.icon}
              </span>
              {t(item.key)}
            </button>
          );
        })}

      </nav>

      {/* ── Content Area ─────────────────────────────────────── */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Scrollable content */}
        <div
          className="settings-scroll"
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "20px 24px",
          }}
        >
          {section === "appearance" && (
            <AppearanceSection
              draft={draft}
              setDraft={setDraft}
              palette={palette}
              draftPalette={draftPalette}
              draftColors={draftColors}
              setColor={setColor}
              clearColors={clearColors}
              onReset={resetAppearance}
              t={t}
            />
          )}
          {section === "font" && (
            <FontSection draft={draft} setDraft={setDraft} palette={palette} draftPalette={draftPalette} draftColors={draftColors} systemFonts={systemFonts} fontsLoading={fontsLoading} onReset={resetFont} t={t} />
          )}
          {section === "general" && (
            <GeneralSection draft={draft} setDraft={setDraft} palette={palette} onReset={resetGeneral} t={t} />
          )}
          {section === "profiles" && (
            <ProfilesSection
              profiles={profiles}
              palette={palette}
              t={t}
              onChange={(updated) => {
                setProfiles(updated);
                saveProfiles(updated);
                onProfilesChange?.(updated);
              }}
            />
          )}
        </div>

        {/* Footer buttons */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "12px 24px",
            borderTop: `1px solid ${palette.surface0}`,
            flexShrink: 0,
          }}
        >
          <button onClick={onClose} style={btnStyle(palette.surface1, palette.text)}>
            {t("settings.cancel")}
          </button>
          <button onClick={handleSave} style={btnStyle(palette.blue, palette.crust)}>
            {t("settings.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Section: Appearance (Theme + Colors merged) ────────────────────

type PaletteType = ReturnType<typeof import("../lib/config").getPalette>;

function AppearanceSection({ draft, setDraft, palette, draftPalette, draftColors, setColor, clearColors, onReset, t }: {
  draft: AppConfig;
  setDraft: (d: AppConfig) => void;
  palette: PaletteType;
  draftPalette: (typeof themes)[ThemeName];
  draftColors: TerminalColors;
  setColor: (key: keyof TerminalColors, value: string) => void;
  clearColors: () => void;
  onReset: () => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}) {
  const hasCustomColors = !!draft.terminalColors && Object.keys(draft.terminalColors).length > 0;

  const selectPreset = (name: ThemeName) => {
    const { terminalColors: _, ...rest } = draft;
    setDraft({ ...(rest as AppConfig), theme: name });
  };

  const activateCustom = () => {
    if (!hasCustomColors) {
      setDraft({
        ...draft,
        terminalColors: {
          background: draftPalette.base,
          foreground: draftPalette.text,
          cursor: draftPalette.rosewater,
          selectionBackground: draftPalette.surface2,
        },
      });
    }
  };

  return (
    <>
      <SectionTitle>{t("settings.theme")}</SectionTitle>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {THEME_KEYS.map((opt) => {
          const p = themes[opt.name];
          const selected = draft.theme === opt.name && !hasCustomColors;
          return (
            <div
              key={opt.name}
              onClick={() => selectPreset(opt.name)}
              style={{
                padding: "12px 14px",
                borderRadius: 8,
                cursor: "pointer",
                border: selected ? `2px solid ${palette.blue}` : `1px solid ${palette.surface1}`,
                background: p.base,
                transition: "border-color 0.15s, box-shadow 0.15s",
                boxShadow: selected ? `0 0 0 1px ${palette.blue}40` : "none",
              }}
            >
              <div style={{ fontSize: 12, color: p.text, marginBottom: 8, fontWeight: selected ? 600 : 400 }}>
                {t(opt.key)}
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                {[p.red, p.green, p.blue, p.yellow, p.pink, p.teal].map((c, i) => (
                  <span
                    key={i}
                    style={{
                      display: "inline-block",
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      background: c,
                    }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Custom theme card */}
      <div
        onClick={activateCustom}
        style={{
          marginTop: 8,
          padding: "12px 14px",
          borderRadius: 8,
          cursor: "pointer",
          border: hasCustomColors ? `2px solid ${palette.blue}` : `1px solid ${palette.surface1}`,
          background: hasCustomColors ? (draftColors.background || draftPalette.base) : palette.surface0,
          transition: "border-color 0.15s, box-shadow 0.15s",
          boxShadow: hasCustomColors ? `0 0 0 1px ${palette.blue}40` : "none",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <span style={{ fontSize: 14, opacity: 0.7 }}>✎</span>
        <span style={{
          fontSize: 12,
          color: hasCustomColors ? (draftColors.foreground || draftPalette.text) : palette.subtext0,
          fontWeight: hasCustomColors ? 600 : 400,
        }}>
          {t("settings.themeCustom")}
        </span>
        {hasCustomColors && (
          <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
            {[
              draftColors.background || draftPalette.base,
              draftColors.foreground || draftPalette.text,
              draftColors.cursor || draftPalette.rosewater,
              draftColors.selectionBackground || draftPalette.surface2,
            ].map((c, i) => (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  width: 16,
                  height: 16,
                  borderRadius: "50%",
                  background: c,
                  border: `1px solid ${palette.surface1}`,
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Color pickers (shown when Custom is active) */}
      {hasCustomColors && (
        <>
          <SectionTitle style={{ marginTop: 20 }}>{t("settings.terminalColors")}</SectionTitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <ColorRow
              label={t("settings.background")}
              value={draftColors.background || draftPalette.base}
              isCustom={!!draftColors.background}
              palette={palette}
              onChange={(v) => setColor("background", v)}
            />
            <ColorRow
              label={t("settings.foreground")}
              value={draftColors.foreground || draftPalette.text}
              isCustom={!!draftColors.foreground}
              palette={palette}
              onChange={(v) => setColor("foreground", v)}
            />
            <ColorRow
              label={t("settings.cursorColor")}
              value={draftColors.cursor || draftPalette.rosewater}
              isCustom={!!draftColors.cursor}
              palette={palette}
              onChange={(v) => setColor("cursor", v)}
            />
            <ColorRow
              label={t("settings.selectionBg")}
              value={draftColors.selectionBackground || draftPalette.surface2}
              isCustom={!!draftColors.selectionBackground}
              palette={palette}
              onChange={(v) => setColor("selectionBackground", v)}
            />
          </div>
          <button
            onClick={clearColors}
            style={{
              marginTop: 12,
              padding: "6px 12px",
              borderRadius: 5,
              border: `1px solid ${palette.surface1}`,
              background: "transparent",
              color: palette.subtext0,
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {t("settings.useThemeDefaults")}
          </button>
        </>
      )}

      {/* Preview */}
      <SectionTitle style={{ marginTop: 24 }}>{t("settings.preview")}</SectionTitle>
      <div
        style={{
          background: draftColors.background || draftPalette.base,
          border: `1px solid ${draftPalette.surface0}`,
          borderRadius: 8,
          padding: 14,
          fontFamily: draft.font.family,
          fontSize: draft.font.size,
          lineHeight: draft.font.lineHeight,
          color: draftColors.foreground || draftPalette.text,
        }}
      >
        <span style={{ color: draftPalette.green }}>user</span>
        <span style={{ color: draftColors.foreground || draftPalette.text }}>@</span>
        <span style={{ color: draftPalette.blue }}>mac</span>
        <span style={{ color: draftColors.foreground || draftPalette.text }}> ~ $ </span>
        <span style={{ color: draftPalette.red }}>ls</span>
        <span style={{ color: draftColors.foreground || draftPalette.text }}> -la</span>
        <div style={{ marginTop: 4 }}>
          <span style={{ color: draftPalette.blue }}>drwxr-xr-x</span>
          <span style={{ color: draftColors.foreground || draftPalette.text }}>  5 user staff  160 Mar 29 </span>
          <span style={{ color: draftPalette.yellow }}>Documents</span>
        </div>
      </div>

      <ResetButton palette={palette} onClick={onReset} t={t} />
    </>
  );
}

// ── Section: Font ────────────────────────────────────────────────

function FontSection({ draft, setDraft, palette, draftPalette, draftColors, systemFonts, fontsLoading, onReset, t }: {
  draft: AppConfig;
  setDraft: (d: AppConfig) => void;
  palette: PaletteType;
  draftPalette: (typeof themes)[ThemeName];
  draftColors: TerminalColors;
  systemFonts: string[];
  fontsLoading: boolean;
  onReset: () => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const usedFonts = getUsedFonts();

  const currentValue = draft.font.family;
  const currentFamily = currentValue.split(",")[0].replace(/"/g, "").trim();
  const usedFontSet = new Set(usedFonts);
  const recentFonts = systemFonts.filter((f) => usedFontSet.has(`"${f}", monospace`));
  const recentFontValues = new Set(recentFonts);
  const otherFonts = systemFonts.filter((f) => !recentFontValues.has(f));

  const lowerSearch = search.toLowerCase();
  const filteredRecent = recentFonts.filter((f) => f.toLowerCase().includes(lowerSearch));
  const filteredOther = otherFonts.filter((f) => f.toLowerCase().includes(lowerSearch));

  const selectFont = (name: string) => {
    setDraft({ ...draft, font: { ...draft.font, family: `"${name}", monospace` } });
    setOpen(false);
    setSearch("");
  };

  const isSelected = (name: string) => currentValue === `"${name}", monospace`;

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <>
      <SectionTitle>{t("settings.fontFamily")}</SectionTitle>

      {/* Dropdown trigger + panel */}
      <div ref={dropdownRef} style={{ position: "relative" }}>
        {/* Trigger button */}
        <div
          onClick={() => setOpen(!open)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 12px",
            borderRadius: 6,
            border: `1px solid ${open ? palette.blue : palette.surface1}`,
            background: palette.surface0,
            color: palette.text,
            fontSize: 13,
            cursor: "pointer",
            transition: "border-color 0.15s",
          }}
        >
          <span style={{ fontFamily: currentValue, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {fontsLoading ? t("settings.fontsLoading") : currentFamily}
          </span>
          <span style={{ fontSize: 10, opacity: 0.5, marginLeft: 8, flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}>
            ▼
          </span>
        </div>

        {/* Dropdown panel */}
        {open && (
          <div style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 10,
            borderRadius: 8,
            border: `1px solid ${palette.surface1}`,
            background: palette.surface0,
            boxShadow: `0 8px 24px ${palette.crust}80`,
            overflow: "hidden",
          }}>
            {/* Search */}
            <div style={{ padding: "8px 8px 4px" }}>
              <div style={{ position: "relative" }}>
                <span style={{
                  position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)",
                  fontSize: 12, opacity: 0.4, pointerEvents: "none",
                }}>
                  &#x2315;
                </span>
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("settings.fontSearch")}
                  style={{
                    width: "100%",
                    padding: "6px 8px 6px 26px",
                    borderRadius: 5,
                    border: `1px solid ${palette.surface1}`,
                    background: palette.mantle,
                    color: palette.text,
                    fontSize: 12,
                    outline: "none",
                    boxSizing: "border-box",
                  }}
                />
              </div>
            </div>

            {/* List */}
            <div
              className="settings-scroll"
              style={{ maxHeight: 200, overflowY: "auto" }}
            >
              {filteredRecent.length > 0 && (
                <>
                  <div style={{
                    padding: "6px 12px 4px",
                    fontSize: 10,
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: palette.subtext0,
                    opacity: 0.7,
                    position: "sticky",
                    top: 0,
                    background: palette.surface0,
                    zIndex: 1,
                  }}>
                    {t("settings.recentFonts")}
                  </div>
                  {filteredRecent.map((f) => (
                    <FontRow key={`r-${f}`} name={f} selected={isSelected(f)} palette={palette} onClick={() => selectFont(f)} />
                  ))}
                  <div style={{ height: 1, background: palette.surface1, margin: "4px 12px", opacity: 0.5 }} />
                </>
              )}
              {filteredOther.length > 0 && (
                <>
                  <div style={{
                    padding: "6px 12px 4px",
                    fontSize: 10,
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: palette.subtext0,
                    opacity: 0.7,
                    position: "sticky",
                    top: 0,
                    background: palette.surface0,
                    zIndex: 1,
                  }}>
                    {t("settings.allFonts")}
                  </div>
                  {filteredOther.map((f) => (
                    <FontRow key={f} name={f} selected={isSelected(f)} palette={palette} onClick={() => selectFont(f)} />
                  ))}
                </>
              )}
              {filteredRecent.length === 0 && filteredOther.length === 0 && (
                <div style={{
                  padding: 20, textAlign: "center", fontSize: 12, color: palette.subtext0,
                }}>
                  No matching fonts
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Font Size */}
      <SectionTitle style={{ marginTop: 20 }}>{t("settings.fontSize", { size: draft.font.size })}</SectionTitle>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button
          onClick={() => setDraft({ ...draft, font: { ...draft.font, size: Math.max(10, draft.font.size - 1) } })}
          style={stepBtnStyle(palette)}
        >
          &minus;
        </button>
        <input
          type="range"
          min={10}
          max={24}
          step={1}
          value={draft.font.size}
          onChange={(e) => setDraft({ ...draft, font: { ...draft.font, size: +e.target.value } })}
          style={{ flex: 1, accentColor: palette.blue }}
        />
        <button
          onClick={() => setDraft({ ...draft, font: { ...draft.font, size: Math.min(24, draft.font.size + 1) } })}
          style={stepBtnStyle(palette)}
        >
          +
        </button>
        <span style={{
          fontSize: 12, color: palette.text, fontWeight: 600,
          background: palette.surface0, padding: "4px 8px", borderRadius: 4,
          minWidth: 36, textAlign: "center",
          border: `1px solid ${palette.surface1}`,
        }}>
          {draft.font.size}px
        </span>
      </div>

      {/* Line Height */}
      <SectionTitle style={{ marginTop: 20 }}>{t("settings.lineHeight", { value: draft.font.lineHeight.toFixed(1) })}</SectionTitle>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button
          onClick={() => setDraft({ ...draft, font: { ...draft.font, lineHeight: Math.max(1.0, +(draft.font.lineHeight - 0.1).toFixed(1)) } })}
          style={stepBtnStyle(palette)}
        >
          &minus;
        </button>
        <input
          type="range"
          min={1.0}
          max={2.0}
          step={0.1}
          value={draft.font.lineHeight}
          onChange={(e) => setDraft({ ...draft, font: { ...draft.font, lineHeight: +e.target.value } })}
          style={{ flex: 1, accentColor: palette.blue }}
        />
        <button
          onClick={() => setDraft({ ...draft, font: { ...draft.font, lineHeight: Math.min(2.0, +(draft.font.lineHeight + 0.1).toFixed(1)) } })}
          style={stepBtnStyle(palette)}
        >
          +
        </button>
        <span style={{
          fontSize: 12, color: palette.text, fontWeight: 600,
          background: palette.surface0, padding: "4px 8px", borderRadius: 4,
          minWidth: 36, textAlign: "center",
          border: `1px solid ${palette.surface1}`,
        }}>
          {draft.font.lineHeight.toFixed(1)}
        </span>
      </div>

      {/* Preview */}
      <SectionTitle style={{ marginTop: 24 }}>{t("settings.preview")}</SectionTitle>
      <div
        style={{
          background: draftColors.background || draftPalette.base,
          border: `1px solid ${draftPalette.surface0}`,
          borderRadius: 8,
          padding: 14,
          fontFamily: draft.font.family,
          fontSize: draft.font.size,
          lineHeight: draft.font.lineHeight,
          color: draftColors.foreground || draftPalette.text,
        }}
      >
        <div>ABCDEFGHIJKLM 0123456789</div>
        <div>abcdefghijklm ~!@#$%^&amp;*()</div>
        <div>가나다라마바사 아자차카타파하</div>
      </div>

      <ResetButton palette={palette} onClick={onReset} t={t} />
    </>
  );
}

function FontRow({ name, selected, palette, onClick }: {
  name: string;
  selected: boolean;
  palette: { blue: string; surface0: string; surface1: string; text: string; subtext0: string };
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "7px 12px",
        cursor: "pointer",
        background: selected ? `${palette.blue}18` : "transparent",
        borderLeft: selected ? `2px solid ${palette.blue}` : "2px solid transparent",
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => {
        if (!selected) e.currentTarget.style.background = `${palette.surface1}60`;
      }}
      onMouseLeave={(e) => {
        if (!selected) e.currentTarget.style.background = "transparent";
      }}
    >
      <span style={{
        fontFamily: `"${name}", monospace`,
        fontSize: 13,
        color: selected ? palette.blue : palette.text,
        fontWeight: selected ? 600 : 400,
      }}>
        {name}
      </span>
      <span style={{
        fontFamily: `"${name}", monospace`,
        fontSize: 11,
        color: palette.subtext0,
        opacity: 0.6,
      }}>
        abc 123
      </span>
    </div>
  );
}

function stepBtnStyle(palette: { surface0: string; surface1: string; text: string }): React.CSSProperties {
  return {
    width: 28,
    height: 28,
    borderRadius: 6,
    border: `1px solid ${palette.surface1}`,
    background: palette.surface0,
    color: palette.text,
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    padding: 0,
    lineHeight: 1,
  };
}

// ── Section: General ─────────────────────────────────────────────

function GeneralSection({ draft, setDraft, palette, onReset, t }: {
  draft: AppConfig;
  setDraft: (d: AppConfig) => void;
  palette: PaletteType;
  onReset: () => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}) {
  return (
    <>
      <SectionTitle>{t("settings.language")}</SectionTitle>
      <div style={{ display: "flex", gap: 8 }}>
        {LOCALE_OPTIONS.map((opt) => {
          const selected = draft.locale === opt.value;
          const resolved = opt.value === "system" ? resolveLocale("system") : null;
          const displayLabel = opt.label ?? t("settings.languageSystem");
          return (
            <div
              key={opt.value}
              onClick={() => setDraft({ ...draft, locale: opt.value })}
              style={{
                flex: 1,
                padding: "10px 14px",
                borderRadius: 6,
                cursor: "pointer",
                border: selected ? `2px solid ${palette.blue}` : `1px solid ${palette.surface1}`,
                background: selected ? palette.surface0 : "transparent",
                color: palette.text,
                fontSize: 13,
                textAlign: "center",
                fontWeight: selected ? 600 : 400,
                transition: "border-color 0.15s, background 0.15s",
              }}
            >
              {displayLabel}
              {resolved && (
                <span style={{ fontSize: 11, opacity: 0.5, marginLeft: 4 }}>
                  ({resolved === "ko" ? "한국어" : "English"})
                </span>
              )}
            </div>
          );
        })}
      </div>

      <ResetButton palette={palette} onClick={onReset} t={t} />
    </>
  );
}

// ── Shared UI Components ─────────────────────────────────────────

function SectionTitle({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.05em",
        marginBottom: 10,
        opacity: 0.5,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function ResetButton({ palette, onClick, t }: {
  palette: { surface1: string; subtext0: string };
  onClick: () => void;
  t: (key: MessageKey) => string;
}) {
  return (
    <div style={{ marginTop: 24, paddingTop: 16, borderTop: `1px solid ${palette.surface1}30` }}>
      <button
        onClick={onClick}
        style={{
          padding: "6px 12px",
          borderRadius: 5,
          border: `1px solid ${palette.surface1}`,
          background: "transparent",
          color: palette.subtext0,
          fontSize: 11,
          cursor: "pointer",
        }}
      >
        {t("settings.reset")}
      </button>
    </div>
  );
}

function ColorRow({
  label,
  value,
  isCustom,
  palette,
  onChange,
}: {
  label: string;
  value: string;
  isCustom: boolean;
  palette: { surface0: string; surface1: string; text: string; subtext0: string };
  onChange: (value: string) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: 6,
        background: palette.surface0,
        border: `1px solid ${isCustom ? palette.surface1 : palette.surface0}`,
      }}
    >
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: 28,
          height: 28,
          border: "none",
          borderRadius: 4,
          padding: 0,
          cursor: "pointer",
          background: "transparent",
        }}
      />
      <span style={{ fontSize: 12, color: palette.text, flex: 1 }}>
        {label}
      </span>
      <span style={{ fontSize: 10, color: palette.subtext0, fontFamily: "monospace" }}>
        {value.toUpperCase()}
      </span>
    </div>
  );
}

// ── Section: Profiles ──────────────────────────────────────────

function ProfilesSection({ profiles, palette, t, onChange }: {
  profiles: Profile[];
  palette: PaletteType;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onChange: (profiles: Profile[]) => void;
}) {
  const [editing, setEditing] = useState<Profile | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftShell, setDraftShell] = useState("");
  const [draftCwd, setDraftCwd] = useState("");
  const [draftEnv, setDraftEnv] = useState("");

  const startNew = () => {
    setEditing({ id: "", name: "", createdAt: 0 });
    setDraftName("");
    setDraftShell("");
    setDraftCwd("");
    setDraftEnv("");
  };

  const startEdit = (p: Profile) => {
    setEditing(p);
    setDraftName(p.name);
    setDraftShell(p.shell || "");
    setDraftCwd(p.cwd || "");
    setDraftEnv(
      p.env ? Object.entries(p.env).map(([k, v]) => `${k}=${v}`).join("\n") : "",
    );
  };

  const saveProfile = () => {
    if (!draftName.trim()) return;
    const env: Record<string, string> = {};
    for (const line of draftEnv.split("\n")) {
      const eq = line.indexOf("=");
      if (eq > 0) {
        env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
    }
    const hasEnv = Object.keys(env).length > 0;

    if (editing && editing.id) {
      // Update existing
      const updated = profiles.map((p) =>
        p.id === editing.id
          ? {
              ...p,
              name: draftName.trim(),
              ...(draftShell.trim() ? { shell: draftShell.trim() } : { shell: undefined }),
              ...(draftCwd.trim() ? { cwd: draftCwd.trim() } : { cwd: undefined }),
              env: hasEnv ? env : undefined,
            }
          : p,
      );
      onChange(updated);
    } else {
      // Create new
      const newProfile: Profile = {
        id: generateProfileId(),
        name: draftName.trim(),
        ...(draftShell.trim() && { shell: draftShell.trim() }),
        ...(draftCwd.trim() && { cwd: draftCwd.trim() }),
        ...(hasEnv && { env }),
        createdAt: Date.now(),
      };
      onChange([...profiles, newProfile]);
    }
    setEditing(null);
  };

  const deleteProfile = (id: string) => {
    onChange(profiles.filter((p) => p.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const toggleDefault = (id: string) => {
    onChange(
      profiles.map((p) => ({
        ...p,
        isDefault: p.id === id ? !p.isDefault : false,
      })),
    );
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "7px 10px",
    borderRadius: 5,
    border: `1px solid ${palette.surface1}`,
    background: palette.mantle,
    color: palette.text,
    fontSize: 12,
    outline: "none",
    boxSizing: "border-box",
  };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <SectionTitle style={{ marginBottom: 0 }}>{t("settings.nav.profiles")}</SectionTitle>
        <button
          onClick={startNew}
          style={{
            padding: "5px 12px",
            borderRadius: 5,
            border: `1px solid ${palette.surface1}`,
            background: palette.surface0,
            color: palette.text,
            fontSize: 11,
            cursor: "pointer",
          }}
        >
          + {t("profile.new")}
        </button>
      </div>

      {/* Profile list */}
      {profiles.length === 0 && !editing && (
        <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: palette.subtext0 }}>
          {t("profile.empty")}
        </div>
      )}

      {profiles.map((p) => (
        <div
          key={p.id}
          style={{
            padding: "10px 12px",
            borderRadius: 6,
            border: `1px solid ${editing?.id === p.id ? palette.blue : palette.surface1}`,
            background: palette.surface0,
            marginBottom: 6,
          }}
        >
          {editing?.id === p.id ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div>
                <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                  {t("profile.name")}
                </label>
                <input value={draftName} onChange={(e) => setDraftName(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                  {t("profile.shell")}
                </label>
                <input
                  value={draftShell}
                  onChange={(e) => setDraftShell(e.target.value)}
                  placeholder="/bin/zsh"
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                  {t("profile.cwd")}
                </label>
                <input
                  value={draftCwd}
                  onChange={(e) => setDraftCwd(e.target.value)}
                  placeholder="~"
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                  {t("profile.env")}
                </label>
                <textarea
                  value={draftEnv}
                  onChange={(e) => setDraftEnv(e.target.value)}
                  placeholder="KEY=value"
                  rows={3}
                  style={{ ...inputStyle, resize: "vertical", fontFamily: "monospace" }}
                />
              </div>
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <button
                  onClick={() => setEditing(null)}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 5,
                    border: `1px solid ${palette.surface1}`,
                    background: "transparent",
                    color: palette.subtext0,
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  {t("settings.cancel")}
                </button>
                <button
                  onClick={saveProfile}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 5,
                    border: "none",
                    background: palette.blue,
                    color: palette.crust,
                    fontSize: 11,
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  {t("profile.save")}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                onClick={() => toggleDefault(p.id)}
                style={{
                  fontSize: 12,
                  cursor: "pointer",
                  color: p.isDefault ? palette.yellow : palette.surface2,
                }}
                title={t("profile.default")}
              >
                {p.isDefault ? "★" : "☆"}
              </span>
              <span style={{ flex: 1, fontSize: 13, color: palette.text, fontWeight: 500 }}>
                {p.name}
              </span>
              {p.shell && (
                <span style={{ fontSize: 10, color: palette.subtext0, opacity: 0.6 }}>
                  {p.shell}
                </span>
              )}
              <span
                onClick={() => startEdit(p)}
                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = palette.blue; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = palette.overlay0; }}
                style={{ fontSize: 12, color: palette.overlay0, cursor: "pointer", padding: "2px 4px" }}
              >
                ✎
              </span>
              <span
                onClick={() => deleteProfile(p.id)}
                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = palette.red; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = palette.overlay0; }}
                style={{ fontSize: 12, color: palette.overlay0, cursor: "pointer", padding: "2px 4px" }}
              >
                ×
              </span>
            </div>
          )}
        </div>
      ))}

      {/* New profile form (inline, when editing with empty id) */}
      {editing && !editing.id && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 6,
            border: `1px solid ${palette.blue}`,
            background: palette.surface0,
            marginBottom: 6,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div>
              <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                {t("profile.name")}
              </label>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                autoFocus
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                {t("profile.shell")}
              </label>
              <input
                value={draftShell}
                onChange={(e) => setDraftShell(e.target.value)}
                placeholder="/bin/zsh"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                {t("profile.cwd")}
              </label>
              <input
                value={draftCwd}
                onChange={(e) => setDraftCwd(e.target.value)}
                placeholder="~"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ fontSize: 10, color: palette.subtext0, marginBottom: 2, display: "block" }}>
                {t("profile.env")}
              </label>
              <textarea
                value={draftEnv}
                onChange={(e) => setDraftEnv(e.target.value)}
                placeholder="KEY=value"
                rows={3}
                style={{ ...inputStyle, resize: "vertical", fontFamily: "monospace" }}
              />
            </div>
            <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
              <button
                onClick={() => setEditing(null)}
                style={{
                  padding: "5px 12px",
                  borderRadius: 5,
                  border: `1px solid ${palette.surface1}`,
                  background: "transparent",
                  color: palette.subtext0,
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                {t("settings.cancel")}
              </button>
              <button
                onClick={saveProfile}
                style={{
                  padding: "5px 12px",
                  borderRadius: 5,
                  border: "none",
                  background: palette.blue,
                  color: palette.crust,
                  fontSize: 11,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                {t("profile.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function btnStyle(bg: string, fg: string): React.CSSProperties {
  return {
    padding: "8px 20px",
    borderRadius: 6,
    border: "none",
    background: bg,
    color: fg,
    fontSize: 13,
    fontWeight: 500,
    cursor: "pointer",
  };
}
