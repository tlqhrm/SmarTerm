// ── Snippet model & persistence ─────────────────────────────────

export interface Snippet {
  id: string;
  name: string;
  template: string;     // e.g. "ssh {{user}}@{{host}} -p {{port}}"
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = "smarterm-snippets";

export function generateSnippetId(): string {
  return `snip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function loadSnippets(): Snippet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveSnippets(snippets: Snippet[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snippets));
  } catch { /* storage full */ }
}

/** Extract {{varName}} placeholders from a template string. */
export function extractVariables(template: string): string[] {
  const matches = template.match(/\{\{(\w+)\}\}/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const vars: string[] = [];
  for (const m of matches) {
    const name = m.slice(2, -2);
    if (!seen.has(name)) {
      seen.add(name);
      vars.push(name);
    }
  }
  return vars;
}

/** Replace {{varName}} with provided values. */
export function expandTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] ?? `{{${name}}}`);
}
