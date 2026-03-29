import type { CatppuccinPalette } from "../lib/theme";
import type { AppConfig } from "../lib/config";
import { getXtermThemeFromConfig } from "../lib/config";

/** Raw cell data extracted from xterm buffer (color indices, not resolved CSS) */
export interface StyledCell {
  char: string;
  fgColor: number;
  fgMode: number;   // 0=default, 1=palette16, 2=palette256, 3=RGB
  bgColor: number;
  bgMode: number;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

interface InputBarProps {
  cells: StyledCell[];
  cursorX: number;
  isRunning: boolean;
  palette: CatppuccinPalette;
  config: AppConfig;
}

// Maps ANSI 16-color index → xterm ITheme key
const ANSI_16: string[] = [
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
];

function resolveColor(color: number, mode: number, theme: Record<string, unknown>): string | null {
  if (mode === 0) return null;
  if (mode === 1 || (mode === 2 && color < 16)) {
    return (theme[ANSI_16[color]] as string) ?? null;
  }
  if (mode === 2) {
    if (color < 232) {
      const i = color - 16;
      const r = Math.floor(i / 36), g = Math.floor(i / 6) % 6, b = i % 6;
      return `rgb(${r ? r * 40 + 55 : 0},${g ? g * 40 + 55 : 0},${b ? b * 40 + 55 : 0})`;
    }
    const v = (color - 232) * 10 + 8;
    return `rgb(${v},${v},${v})`;
  }
  if (mode === 3) {
    return `rgb(${(color >> 16) & 0xff},${(color >> 8) & 0xff},${color & 0xff})`;
  }
  return null;
}

interface SpanGroup {
  text: string;
  fg: string;
  bg: string | null;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
}

export default function InputBar({ cells, cursorX, isRunning, palette, config }: InputBarProps) {
  const theme = getXtermThemeFromConfig(config) as unknown as Record<string, unknown>;
  const defaultFg = (theme.foreground as string) || palette.text;
  const defaultBg = (theme.background as string) || palette.base;

  // Group consecutive cells with same attributes into spans
  const spans: SpanGroup[] = [];
  for (const cell of cells) {
    let fg = resolveColor(cell.fgColor, cell.fgMode, theme) ?? defaultFg;
    let bg = resolveColor(cell.bgColor, cell.bgMode, theme);
    if (cell.inverse) {
      const tmp = fg;
      fg = bg ?? defaultBg;
      bg = tmp;
    }

    const last = spans[spans.length - 1];
    if (last && last.fg === fg && last.bg === bg && last.bold === cell.bold && last.dim === cell.dim && last.italic === cell.italic && last.underline === cell.underline) {
      last.text += cell.char;
    } else {
      spans.push({ text: cell.char, fg, bg, bold: cell.bold, dim: cell.dim, italic: cell.italic, underline: cell.underline });
    }
  }

  // Render spans with cursor
  let charIdx = 0;
  const rendered: React.ReactNode[] = [];

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const startIdx = charIdx;
    charIdx += span.text.length;

    const style: React.CSSProperties = {
      color: span.fg,
      fontWeight: span.bold ? 700 : 400,
      fontStyle: span.italic ? "italic" : "normal",
      textDecoration: span.underline ? "underline" : "none",
      opacity: span.dim ? 0.5 : 1,
    };
    if (span.bg) style.background = span.bg;

    // Check if cursor falls within this span
    if (!isRunning && cursorX >= startIdx && cursorX < startIdx + span.text.length) {
      const off = cursorX - startIdx;
      rendered.push(
        <span key={i} style={style}>
          {span.text.slice(0, off)}
          <span
            className="inputbar-cursor"
            style={{
              display: "inline-block",
              width: 2,
              height: "1.1em",
              background: (theme.cursor as string) || palette.rosewater,
              verticalAlign: "text-bottom",
            }}
          />
          {span.text.slice(off)}
        </span>
      );
    } else {
      rendered.push(<span key={i} style={style}>{span.text}</span>);
    }
  }

  // Cursor at end of all cells
  if (!isRunning && cursorX >= charIdx) {
    rendered.push(
      <span
        key="cursor-end"
        className="inputbar-cursor"
        style={{
          display: "inline-block",
          width: 2,
          height: "1.1em",
          background: (theme.cursor as string) || palette.rosewater,
          verticalAlign: "text-bottom",
        }}
      />
    );
  }

  return (
    <div
      style={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        padding: "3px 4px",
        background: defaultBg,
        fontFamily: config.font.family,
        fontSize: config.font.size,
        lineHeight: config.font.lineHeight,
        whiteSpace: "nowrap",
        overflow: "hidden",
      }}
    >
      <span style={{ flex: 1, overflow: "hidden", whiteSpace: "nowrap" }}>
        {rendered}
      </span>

      {isRunning && (
        <span
          className="inputbar-running"
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: palette.yellow,
            flexShrink: 0,
            marginLeft: 4,
          }}
        />
      )}
    </div>
  );
}
