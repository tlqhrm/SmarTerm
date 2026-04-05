// ── AI API client for Anthropic ─────────────────────────────

const AI_CONFIG_KEY = "smarterm-ai-config";

export interface AIConfig {
  provider: "anthropic";
  apiKey: string;
  model: string;
}

export function loadAIConfig(): AIConfig | null {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.apiKey && parsed.model) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveAIConfig(config: AIConfig): void {
  try {
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
  } catch {}
}

export interface AIMessage {
  role: "user" | "assistant";
  content: string;
}

export async function sendMessage(
  config: AIConfig,
  messages: AIMessage[],
  systemPrompt: string,
): Promise<string> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1024,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    }),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`API error ${resp.status}: ${err}`);
  }

  const data = await resp.json();
  const textBlock = data.content?.find((b: { type: string }) => b.type === "text");
  return textBlock?.text ?? "No response";
}

export function buildSystemPrompt(context: {
  cwd?: string;
  recentCommands?: string[];
  os?: string;
}): string {
  let prompt = `You are a terminal assistant. Help the user with shell commands and system administration.
Respond concisely. When suggesting commands, use code blocks.
The user's system: ${context.os ?? "macOS"}`;

  if (context.cwd) {
    prompt += `\nCurrent directory: ${context.cwd}`;
  }
  if (context.recentCommands?.length) {
    prompt += `\nRecent commands: ${context.recentCommands.slice(0, 5).join(", ")}`;
  }

  return prompt;
}
