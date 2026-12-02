import { useEffect, useState } from "react";
import type { WorkspaceBranding } from "../types/api";

export const DEFAULT_BRAND_COLOR = "#004B47";
const BRAND_CACHE_KEY = "founders_key_workspace_branding";
export const BRAND_EVENT = "founders-key:brand-updated";

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return { r: 0, g: 75, b: 71 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function ensureButtonContrast(hex: string): string {
  // If an extracted color is very light/pastel, darken slightly so white button text stays legible.
  let current = hex;
  for (let i = 0; i < 6; i++) {
    if (relativeLuminance(current) <= 0.42) break;
    current = mixHex(current, "#0F172A", 0.2);
  }
  return current;
}

function updateFavicon(logoDataUrl: string | null | undefined) {
  const link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
  if (link) {
    link.href = logoDataUrl || "/favicon.svg";
  }
}

export function getCachedBranding(): WorkspaceBranding | null {
  try {
    const raw = localStorage.getItem(BRAND_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WorkspaceBranding;
  } catch {
    return null;
  }
}

export function applyBrandTheme(
  branding?: WorkspaceBranding | null,
  persistCache = true
): string {
  const rawHex = /^#[0-9A-Fa-f]{6}$/.test(branding?.primary_color || "")
    ? branding!.primary_color
    : DEFAULT_BRAND_COLOR;

  const primary = ensureButtonContrast(rawHex);
  const hover = mixHex(primary, "#0F172A", 0.16);
  const soft = mixHex(primary, "#FFFFFF", 0.89);
  const tint = mixHex(primary, "#FFFFFF", 0.96);
  const { r, g, b } = hexToRgb(primary);
  const contrast = relativeLuminance(primary) > 0.55 ? "#0F172A" : "#FFFFFF";

  const root = document.documentElement.style;
  root.setProperty("--brand-primary", primary);
  root.setProperty("--brand-hover", hover);
  root.setProperty("--brand-soft", soft);
  root.setProperty("--brand-tint", tint);
  root.setProperty("--brand-contrast", contrast);
  root.setProperty("--brand-ring", `rgba(${r}, ${g}, ${b}, 0.16)`);

  updateFavicon(branding?.logo_data_url);
  if (branding?.brand_name) {
    document.title = `${branding.brand_name} — Turn metrics into clear moves`;
  } else {
    document.title = "Founders Key — Turn metrics into clear moves";
  }

  if (persistCache) {
    try {
      if (branding) {
        localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(branding));
      } else {
        localStorage.removeItem(BRAND_CACHE_KEY);
      }
    } catch {
      // ignore quota issues
    }
  }

  window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { primary } }));
  return primary;
}

/**
 * Resize an uploaded image file cleanly to a PNG data URL and extract its
 * dominant brand accent color + palette swatches from non-neutral pixels.
 */
export async function extractLogoAndTheme(
  file: File
): Promise<{ dataUrl: string; primaryColor: string; palette: string[] }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select a PNG, JPG, WebP, or GIF image file.");
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read the selected image."));
      el.src = bitmapUrl;
    });

    // Resize to max 240px for crisp rendering + compact base64 storage.
    const maxDim = 240;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/png");

    // Sample on a 64x64 grid for fast dominant color extraction.
    const sampleSize = 64;
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = sampleSize;
    sampleCanvas.height = sampleSize;
    const sCtx = sampleCanvas.getContext("2d");
    if (!sCtx) {
      return { dataUrl, primaryColor: DEFAULT_BRAND_COLOR, palette: [DEFAULT_BRAND_COLOR] };
    }
    sCtx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const pixels = sCtx.getImageData(0, 0, sampleSize, sampleSize).data;

    interface Bucket {
      rSum: number;
      gSum: number;
      bSum: number;
      count: number;
      score: number;
    }
    const buckets = new Map<string, Bucket>();
    const neutralBuckets = new Map<string, Bucket>();

    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const a = pixels[i + 3];
      if (a < 120) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lum = (max + min) / 2;
      const sat = max === min ? 0 : (max - min) / (lum > 127 ? 510 - max - min : max + min);

      // Ignore pure white/near-white background pixels
      if (r > 236 && g > 236 && b > 236) continue;

      const key = `${Math.floor(r / 24)}-${Math.floor(g / 24)}-${Math.floor(b / 24)}`;
      if (sat >= 0.22 && lum >= 22 && lum <= 225) {
        const prev = buckets.get(key) ?? { rSum: 0, gSum: 0, bSum: 0, count: 0, score: 0 };
        prev.rSum += r;
        prev.gSum += g;
        prev.bSum += b;
        prev.count += 1;
        prev.score += 0.6 + sat * 1.8;
        buckets.set(key, prev);
      } else if (lum >= 25 && lum <= 215) {
        const prev = neutralBuckets.get(key) ?? { rSum: 0, gSum: 0, bSum: 0, count: 0, score: 0 };
        prev.rSum += r;
        prev.gSum += g;
        prev.bSum += b;
        prev.count += 1;
        prev.score += 1;
        neutralBuckets.set(key, prev);
      }
    }

    const sorted = [...buckets.values()].sort((a, b) => b.score - a.score);
    const fallbackSorted = [...neutralBuckets.values()].sort((a, b) => b.count - a.count);
    const candidates = sorted.length > 0 ? sorted : fallbackSorted;

    const palette: string[] = [];
    for (const b of candidates) {
      const avgHex = ensureButtonContrast(
        rgbToHex(b.rSum / b.count, b.gSum / b.count, b.bSum / b.count)
      );
      if (!palette.includes(avgHex)) {
        palette.push(avgHex);
      }
      if (palette.length >= 5) break;
    }

    const primaryColor = palette[0] ?? DEFAULT_BRAND_COLOR;
    return {
      dataUrl,
      primaryColor,
      palette: palette.length > 0 ? palette : [DEFAULT_BRAND_COLOR],
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function useBrandColor(): string {
  const [color, setColor] = useState<string>(() => {
    const val = getComputedStyle(document.documentElement)
      .getPropertyValue("--brand-primary")
      .trim();
    return val || DEFAULT_BRAND_COLOR;
  });

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ primary?: string }>).detail;
      if (detail?.primary) {
        setColor(detail.primary);
      }
    };
    window.addEventListener(BRAND_EVENT, handler);
    return () => window.removeEventListener(BRAND_EVENT, handler);
  }, []);

  return color;
}
