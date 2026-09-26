import { create as createQr } from "qrcode";

export type EccLevel = "L" | "M" | "Q" | "H";
export type ModuleShape = "square" | "rounded" | "circle";
export type CornerStyle = "square" | "rounded" | "circle";

export const QUIET_ZONE = 4;
export const SIZE_OPTIONS = [128, 192, 256, 384, 512, 768, 1024] as const;
export const SIZE_DEFAULT = 1024;
export const SIZE_MIN = SIZE_OPTIONS[0];
export const SIZE_MAX = SIZE_OPTIONS[SIZE_OPTIONS.length - 1];
export const LOGO_MIN = 15;
export const LOGO_MAX = 35;
export const LOGO_STEP = 5;
export const LOGO_DEFAULT = 25;

export type QrSpec = {
  version: number;
  modules: number;
  size: number;
  scale: number;
};

export type QrModel = {
  spec: QrSpec | null;
  error: string | null;
};

export type QrStyle = {
  fg: string;
  bg: string;
  ecc: EccLevel;
  size: number;
  modules: ModuleShape;
  corners: CornerStyle;
  logo: string | null;
  logoPercent: number;
};

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeHex(input: string): string | null {
  const match = input.trim().match(HEX);
  if (!match) return null;
  let hex = match[1].toLowerCase();
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((channel) => channel + channel)
      .join("");
  }
  return `#${hex}`;
}

function channel(hex: string, offset: number): number {
  return Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
}

function luminance(hex: string): number {
  const parts = [1, 3, 5].map((offset) => {
    const value = channel(hex, offset);
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

/** Contrast ratio between two #rrggbb colors. Invalid input is treated as strong contrast. */
export function contrastRatio(foreground: string, background: string): number {
  const fg = normalizeHex(foreground);
  const bg = normalizeHex(background);
  if (!fg || !bg) return 21;
  const lighter = Math.max(luminance(fg), luminance(bg));
  const darker = Math.min(luminance(fg), luminance(bg));
  return (lighter + 0.05) / (darker + 0.05);
}

export function snapLogoPercent(value: number): number {
  const stepped = Math.round(value / LOGO_STEP) * LOGO_STEP;
  return Math.min(LOGO_MAX, Math.max(LOGO_MIN, stepped));
}

export function contentHint(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "Phones open this as a link only when it starts with http:// or https://.";
  }
  if (/^https?:\/\//i.test(trimmed)) return "Scanners will open this as a link.";
  if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(trimmed)) {
    return "Add https:// if this should open as a link.";
  }
  return "Encoded as plain text, not a link.";
}

export function downloadName(text: string): string {
  try {
    const host = new URL(text.trim()).hostname.replace(/[^a-z0-9.-]+/gi, "");
    if (host) return `qr-${host}.png`;
  } catch {
    /* Plain text has no host. */
  }
  return "qr-code.png";
}

function capacityMessage(ecc: EccLevel): string {
  if (ecc === "L") return "That text is too long for any QR code. Shorten it.";
  return "That text is too long for this error-correction level. Shorten it, or switch to Low.";
}

/** Largest whole-pixel module size that fits the chosen export, or 2px if that would blur. */
export function resolveExport(modules: number, target: number): { size: number; scale: number } {
  const unit = modules + QUIET_ZONE * 2;
  const fitted = Math.floor(target / unit);
  if (fitted >= 2) return { size: target, scale: fitted };
  return { size: unit * 2, scale: 2 };
}

export function buildModel(text: string, ecc: EccLevel, target: number): QrModel {
  if (!text) return { spec: null, error: null };
  if (text.length > 4096) {
    return {
      spec: null,
      error: "That is too long for a QR code. Shorten it to a few thousand characters.",
    };
  }
  try {
    const qr = createQr(text, { errorCorrectionLevel: ecc });
    const modules = qr.modules.size;
    const exported = resolveExport(modules, target);
    return {
      spec: {
        version: qr.version,
        modules,
        size: exported.size,
        scale: exported.scale,
      },
      error: null,
    };
  } catch (error) {
    const tooBig = error instanceof Error && error.message.includes("too big");
    return {
      spec: null,
      error: tooBig ? capacityMessage(ecc) : "Could not build a QR code from that text.",
    };
  }
}

export function isModuleShape(value: unknown): value is ModuleShape {
  return value === "square" || value === "rounded" || value === "circle";
}

export function isCornerStyle(value: unknown): value is CornerStyle {
  return value === "square" || value === "rounded" || value === "circle";
}

function inFinder(col: number, row: number, n: number): boolean {
  const hit = (col0: number, row0: number) =>
    col >= col0 && col < col0 + 7 && row >= row0 && row < row0 + 7;
  return hit(0, 0) || hit(n - 7, 0) || hit(0, n - 7);
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius === 0) {
    ctx.rect(x, y, w, h);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
  }
  ctx.closePath();
  ctx.fill();
}

function drawModule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  shape: ModuleShape,
) {
  if (shape === "square") {
    ctx.fillRect(x, y, scale, scale);
    return;
  }
  const inset = scale * 0.06;
  const size = scale - inset * 2;
  const px = x + inset;
  const py = y + inset;
  if (shape === "circle") {
    ctx.beginPath();
    ctx.arc(px + size / 2, py + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  fillRoundRect(ctx, px, py, size, size, size * 0.35);
}

function drawFinder(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  scale: number,
  style: CornerStyle,
  fg: string,
  bg: string,
) {
  const x = (QUIET_ZONE + col) * scale;
  const y = (QUIET_ZONE + row) * scale;
  if (style === "circle") {
    const cx = x + 3.5 * scale;
    const cy = y + 3.5 * scale;
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const outer = style === "rounded" ? 1.6 * scale : 0;
  const hole = style === "rounded" ? 1.05 * scale : 0;
  const eye = style === "rounded" ? 0.7 * scale : 0;
  ctx.fillStyle = fg;
  fillRoundRect(ctx, x, y, 7 * scale, 7 * scale, outer);
  ctx.fillStyle = bg;
  fillRoundRect(ctx, x + scale, y + scale, 5 * scale, 5 * scale, hole);
  ctx.fillStyle = fg;
  fillRoundRect(ctx, x + 2 * scale, y + 2 * scale, 3 * scale, 3 * scale, eye);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the logo."));
    image.src = src;
  });
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  modules: number,
  scale: number,
  style: QrStyle,
) {
  if (!image.naturalWidth || !image.naturalHeight) return;
  const symbol = modules * scale;
  const origin = QUIET_ZONE * scale;
  // Stay one module off the 7-module corner eyes.
  const clear = Math.max(0.12, (modules - 16) / modules);
  const fraction = Math.min(style.logoPercent / 100, clear);
  const plate = symbol * fraction;
  const cx = origin + symbol / 2;
  const cy = origin + symbol / 2;
  ctx.fillStyle = style.bg;
  if (style.corners === "circle") {
    ctx.beginPath();
    ctx.arc(cx, cy, plate / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const radius = style.corners === "rounded" ? plate * 0.28 : plate * 0.16;
    fillRoundRect(ctx, cx - plate / 2, cy - plate / 2, plate, plate, radius);
  }
  const inner = plate * 0.92;
  const fit = Math.min(inner / image.naturalWidth, inner / image.naturalHeight);
  const dw = image.naturalWidth * fit;
  const dh = image.naturalHeight * fit;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, cx - dw / 2, cy - dh / 2, dw, dh);
}

export async function renderQrPng(text: string, style: QrStyle): Promise<string> {
  const qr = createQr(text, { errorCorrectionLevel: style.ecc });
  const count = qr.modules.size;
  const exported = resolveExport(count, style.size);
  const crisp = (count + QUIET_ZONE * 2) * exported.scale;
  const canvas = document.createElement("canvas");
  canvas.width = crisp;
  canvas.height = crisp;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the QR code.");

  const crispPixels = style.modules === "square" && style.corners === "square" && !style.logo;
  ctx.imageSmoothingEnabled = !crispPixels;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, crisp, crisp);
  ctx.fillStyle = style.fg;

  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!qr.modules.get(row, col) || inFinder(col, row, count)) continue;
      drawModule(
        ctx,
        (QUIET_ZONE + col) * exported.scale,
        (QUIET_ZONE + row) * exported.scale,
        exported.scale,
        style.modules,
      );
    }
  }

  const finders: [number, number][] = [
    [0, 0],
    [count - 7, 0],
    [0, count - 7],
  ];
  for (const [col, row] of finders) {
    drawFinder(ctx, col, row, exported.scale, style.corners, style.fg, style.bg);
  }

  if (style.logo) {
    const image = await loadImage(style.logo);
    drawLogo(ctx, image, count, exported.scale, style);
  }

  if (crisp === exported.size) return canvas.toDataURL("image/png");

  const fitted = document.createElement("canvas");
  fitted.width = exported.size;
  fitted.height = exported.size;
  const out = fitted.getContext("2d");
  if (!out) throw new Error("Could not draw the QR code.");
  out.imageSmoothingEnabled = false;
  out.drawImage(canvas, 0, 0, exported.size, exported.size);
  return fitted.toDataURL("image/png");
}
