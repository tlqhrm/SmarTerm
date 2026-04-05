import type { Terminal as XTerm } from "@xterm/xterm";

/**
 * iTerm2 OSC 1337 inline image protocol handler.
 * Detects `\033]1337;File=[params]:<base64>\007` sequences in PTY data,
 * extracts the image, and renders it as a decoration overlay in xterm.
 *
 * MVP limitations:
 * - No Kitty protocol support
 * - No reflow on resize
 * - Max width: 80% of terminal
 */

// Regex to detect OSC 1337 File= sequences
// The full sequence: ESC ] 1337 ; File= [params] : <base64> BEL/ST
const OSC1337_START = "\x1b]1337;File=";
const OSC1337_TERMINATORS = ["\x07", "\x1b\\"];

export interface InlineImage {
  data: string; // base64
  width?: string;
  height?: string;
  preserveAspect?: boolean;
  inline?: boolean;
}

/**
 * Extract OSC 1337 image data from a PTY data chunk.
 * Returns { image, cleanData } where cleanData has the OSC sequence removed.
 * Returns null if no image found.
 */
export function extractOSC1337Image(data: string): { image: InlineImage; cleanData: string } | null {
  const startIdx = data.indexOf(OSC1337_START);
  if (startIdx === -1) return null;

  // Find the terminator
  let endIdx = -1;
  let terminatorLen = 0;
  for (const term of OSC1337_TERMINATORS) {
    const idx = data.indexOf(term, startIdx);
    if (idx !== -1 && (endIdx === -1 || idx < endIdx)) {
      endIdx = idx;
      terminatorLen = term.length;
    }
  }

  if (endIdx === -1) return null;

  // Extract the content between File= and terminator
  const content = data.slice(startIdx + OSC1337_START.length, endIdx);

  // Split params and base64 data by ':'
  const colonIdx = content.indexOf(":");
  if (colonIdx === -1) return null;

  const paramsStr = content.slice(0, colonIdx);
  const base64Data = content.slice(colonIdx + 1);

  if (!base64Data) return null;

  // Parse parameters
  const params: Record<string, string> = {};
  for (const part of paramsStr.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx > 0) {
      params[part.slice(0, eqIdx)] = part.slice(eqIdx + 1);
    }
  }

  const image: InlineImage = {
    data: base64Data,
    inline: params.inline === "1",
    preserveAspect: params.preserveAspectRatio !== "0",
  };

  if (params.width) image.width = params.width;
  if (params.height) image.height = params.height;

  const cleanData = data.slice(0, startIdx) + data.slice(endIdx + terminatorLen);

  return { image, cleanData };
}

/**
 * Render an inline image as an xterm decoration overlay.
 */
export function renderInlineImage(term: XTerm, image: InlineImage): void {
  if (!image.data) return;

  try {
    const marker = term.registerMarker(0);
    if (!marker) return;

    const deco = term.registerDecoration({
      marker,
      width: term.cols,
    });

    if (!deco) return;

    deco.onRender((el) => {
      // Only set up once
      if (el.dataset.imageRendered) return;
      el.dataset.imageRendered = "1";

      el.style.overflow = "visible";
      el.style.pointerEvents = "none";
      el.style.zIndex = "50";

      const img = document.createElement("img");

      // Detect MIME type from base64 header or default to png
      const mimeType = detectMimeType(image.data);
      img.src = `data:${mimeType};base64,${image.data}`;

      // Max 80% of terminal width
      img.style.maxWidth = "80%";
      img.style.maxHeight = "300px";
      img.style.display = "block";
      img.style.borderRadius = "4px";
      img.style.marginTop = "2px";

      if (image.width) {
        const w = parseDimension(image.width, term.cols);
        if (w) img.style.width = w;
      }
      if (image.height) {
        const h = parseDimension(image.height, 50); // arbitrary max rows
        if (h) img.style.height = h;
      }

      if (image.preserveAspect !== false) {
        img.style.objectFit = "contain";
      }

      el.appendChild(img);
    });
  } catch {
    // Decoration API may fail
  }
}

function detectMimeType(base64: string): string {
  // Check first few chars of base64 for magic bytes
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("iVBOR")) return "image/png";
  if (base64.startsWith("R0lGOD")) return "image/gif";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/png"; // default
}

function parseDimension(value: string, maxCells: number): string | null {
  // iTerm2 dimension formats: Npx, N%, Nauto, N (cells)
  if (value.endsWith("px")) return value;
  if (value.endsWith("%")) return value;
  const n = parseInt(value);
  if (!isNaN(n) && n > 0 && n <= maxCells) {
    // Approximate cell width (8px) * cells
    return `${n * 8}px`;
  }
  return null;
}

/**
 * Check if data might contain an OSC 1337 image sequence.
 * Fast check before doing full parsing.
 */
export function hasOSC1337(data: string): boolean {
  return data.includes(OSC1337_START);
}
