import { useCallback, useEffect, useRef, useState } from "react";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n } from "../lib/i18n";
import Dropdown from "./Dropdown";
import {
  type AIConfig,
  type AIMessage,
  loadAIConfig,
  saveAIConfig,
  sendMessage,
  buildSystemPrompt,
} from "../lib/ai";

interface AIPanelProps {
  palette: CatppuccinPalette;
  onClose: () => void;
  onInsert: (text: string) => void;
  cwd?: string;
  recentCommands?: string[];
}

export default function AIPanel({ palette, onClose, onInsert, cwd, recentCommands }: AIPanelProps) {
  const { t } = useI18n();
  const [config, setConfig] = useState<AIConfig | null>(loadAIConfig);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(!config?.apiKey);
  const [apiKey, setApiKey] = useState(config?.apiKey ?? "");
  const [model, setModel] = useState(config?.model ?? "claude-sonnet-4-5-20250929");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showSettings) inputRef.current?.focus();
  }, [showSettings]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSaveConfig = () => {
    if (!apiKey.trim()) return;
    const cfg: AIConfig = { provider: "anthropic", apiKey: apiKey.trim(), model };
    saveAIConfig(cfg);
    setConfig(cfg);
    setShowSettings(false);
  };

  const handleSend = useCallback(async () => {
    if (!input.trim() || !config || loading) return;

    const userMsg: AIMessage = { role: "user", content: input.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setLoading(true);

    try {
      const systemPrompt = buildSystemPrompt({ cwd, recentCommands, os: "macOS" });
      const response = await sendMessage(config, newMessages, systemPrompt);
      setMessages([...newMessages, { role: "assistant", content: response }]);
    } catch (err) {
      setMessages([...newMessages, { role: "assistant", content: `Error: ${err}` }]);
    } finally {
      setLoading(false);
    }
  }, [input, config, loading, messages, cwd, recentCommands]);

  const extractCodeBlock = (text: string): string | null => {
    const match = text.match(/```(?:\w+)?\n([\s\S]*?)```/);
    return match ? match[1].trim() : null;
  };

  return (
    <div
      style={{
        position: "absolute",
        bottom: 16,
        right: 16,
        width: 400,
        maxHeight: 420,
        borderRadius: 12,
        border: `1px solid ${palette.surface1}`,
        background: palette.surface0,
        boxShadow: `0 12px 40px ${palette.crust}90`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        zIndex: 200,
      }}
    >
      {/* Header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 14px",
        borderBottom: `1px solid ${palette.surface1}`,
        flexShrink: 0,
      }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: palette.text }}>
          {t("ai.title")}
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          <span
            onClick={() => setShowSettings(!showSettings)}
            style={{ fontSize: 12, color: palette.overlay0, cursor: "pointer", padding: "2px 4px" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = palette.text; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = palette.overlay0; }}
          >
            ⚙
          </span>
          <span
            onClick={onClose}
            style={{ fontSize: 14, color: palette.overlay0, cursor: "pointer", padding: "2px 4px" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = palette.red; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = palette.overlay0; }}
          >
            ×
          </span>
        </div>
      </div>

      {showSettings ? (
        /* Settings view */
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <label style={{ fontSize: 10, color: palette.subtext0, display: "block", marginBottom: 3 }}>
              {t("ai.apiKey")}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-ant-..."
              style={{
                width: "100%",
                padding: "7px 10px",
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
          <div>
            <label style={{ fontSize: 10, color: palette.subtext0, display: "block", marginBottom: 3 }}>
              {t("ai.model")}
            </label>
            <Dropdown
              value={model}
              onChange={setModel}
              palette={palette}
              options={[
                { value: "claude-sonnet-4-5-20250929", label: "Claude Sonnet 4.5" },
                { value: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5" },
                { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
              ]}
            />
          </div>
          <button
            onClick={handleSaveConfig}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: palette.blue,
              color: palette.crust,
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
              alignSelf: "flex-end",
            }}
          >
            {t("settings.save")}
          </button>
        </div>
      ) : (
        <>
          {/* Messages */}
          <div
            ref={scrollRef}
            className="settings-scroll"
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "10px 14px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              minHeight: 200,
            }}
          >
            {messages.length === 0 && (
              <div style={{ textAlign: "center", color: palette.surface2, fontSize: 11, padding: 20 }}>
                {t("ai.placeholder")}
              </div>
            )}
            {messages.map((msg, i) => (
              <div
                key={i}
                style={{
                  alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  background: msg.role === "user" ? palette.blue + "20" : palette.mantle,
                  color: palette.text,
                  fontSize: 12,
                  lineHeight: 1.5,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {msg.content}
                {msg.role === "assistant" && extractCodeBlock(msg.content) && (
                  <button
                    onClick={() => onInsert(extractCodeBlock(msg.content)!)}
                    style={{
                      marginTop: 6,
                      padding: "3px 10px",
                      borderRadius: 4,
                      border: `1px solid ${palette.blue}40`,
                      background: palette.blue + "15",
                      color: palette.blue,
                      fontSize: 10,
                      cursor: "pointer",
                      display: "block",
                    }}
                  >
                    {t("ai.insert")}
                  </button>
                )}
              </div>
            ))}
            {loading && (
              <div style={{ fontSize: 11, color: palette.subtext0, padding: 4 }}>
                ...
              </div>
            )}
          </div>

          {/* Input bar */}
          <div style={{
            display: "flex",
            gap: 6,
            padding: "10px 14px",
            borderTop: `1px solid ${palette.surface1}`,
            flexShrink: 0,
          }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
                if (e.key === "Escape") onClose();
                e.stopPropagation();
              }}
              placeholder={t("ai.placeholder")}
              style={{
                flex: 1,
                padding: "7px 10px",
                borderRadius: 6,
                border: `1px solid ${palette.surface1}`,
                background: palette.mantle,
                color: palette.text,
                fontSize: 12,
                outline: "none",
              }}
            />
            <button
              onClick={handleSend}
              disabled={loading || !input.trim()}
              style={{
                padding: "7px 14px",
                borderRadius: 6,
                border: "none",
                background: loading ? palette.surface1 : palette.blue,
                color: palette.crust,
                fontSize: 12,
                fontWeight: 500,
                cursor: loading ? "default" : "pointer",
                flexShrink: 0,
              }}
            >
              ↑
            </button>
          </div>
        </>
      )}
    </div>
  );
}
