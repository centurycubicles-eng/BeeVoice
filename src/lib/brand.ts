export type Brand = {
  id: number; name: string; main: number; color: string; theme: "light" | "dark"; font: "modern" | "elegant" | "rounded";
  corners: "sharp" | "soft" | "round"; support: string; powered: number; has_logo: number; updated_at: string;
};
export const FONTS = { modern: "Modern", elegant: "Elegant", rounded: "Rounded" } as const;
export const CORNERS = { sharp: "Sharp", soft: "Soft", round: "Round" } as const;
export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t) as RGB); };
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Turns one customer colour into a full palette. Text colours are stepped until readable, so any colour a customer picks is safe. */
export function brandVars(b: Pick<Brand, "color" | "theme" | "corners">): Record<string, string> {
  const color = isHex(b.color) ? b.color : "#f5a623", dark = b.theme === "dark";
  const card = dark ? mix("#19181d", color, 0.025) : "#ffffff";
  const soft = mix(card, color, dark ? 0.17 : 0.11);
  const toward = dark ? "#ffffff" : "#000000";
  let ink = color;
  for (let i = 1; i <= 20 && Math.min(contrast(ink, card), contrast(ink, soft)) < 4.6; i++) ink = mix(color, toward, i / 20);
  const r = { sharp: 4, soft: 14, round: 24 }[b.corners] ?? 14;
  return {
    "--brand": color, "--on-brand": contrast(color, "#ffffff") >= 4.5 ? "#ffffff" : contrast(color, "#121115") >= contrast(color, "#ffffff") ? "#121115" : "#ffffff",
    "--brand-ink": ink, "--brand-soft": soft, "--card": card,
    "--shell": dark ? mix("#0b0a0d", color, 0.02) : mix("#eeeef1", color, 0.045), "--panel": dark ? mix("#121115", color, 0.02) : mix("#fafafb", color, 0.012),
    "--sunken": dark ? mix("#25232b", color, 0.03) : mix("#f1f1f4", color, 0.03), "--line": dark ? mix("#2d2b34", color, 0.04) : mix("#e4e4e9", color, 0.04),
    "--field": dark ? "#6f6b7a" : "#8f8b9a", "--ink": dark ? "#f6f4f8" : "#16141b", "--mute": dark ? "#aaa5b5" : "#5f5b69",
    "--stage-a": mix("#0c0b0f", color, 0.3), "--stage-b": mix("#0c0b0f", color, 0.06), "--orb-hi": mix(color, "#ffffff", 0.62), "--orb-lo": mix(color, "#08070a", 0.62),
    "--r": `${r}px`, "--r-s": `${Math.min(r, r > 14 ? 999 : 10)}px`,
  };
}
export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? "").join("").toUpperCase() || "?";
