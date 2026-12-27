"use client";
import { Check, Phone, Upload } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState, type CSSProperties } from "react";
import { saveBrand } from "@/app/actions";
import { Orb } from "@/components/ui";
import { brandVars, CORNERS, FONTS, initials, isHex, type Brand } from "@/lib/brand";

const SWATCHES = ["#f5a623", "#c98a5b", "#b3382c", "#d6336c", "#7a5cf0", "#3f5be6", "#0b87b5", "#0e8f7e", "#3f7d3a", "#2b2b33"];

/** The most common strong colour in the logo, ignoring white, grey, black and see-through pixels. */
async function logoColour(url: string): Promise<string | null> {
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(img, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data, bins = new Map<string, [number, number, number, number]>();
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (a < 200 || hi < 40 || (hi - lo) / hi < 0.25) continue;
    const k = [r, g, b].map((v) => v >> 5).join(), n = bins.get(k) ?? [0, 0, 0, 0]; bins.set(k, [n[0] + 1, n[1] + r, n[2] + g, n[3] + b]);
  }
  const top = [...bins.values()].sort((a, b) => b[0] - a[0])[0];
  return top ? "#" + top.slice(1).map((v) => Math.round(v / top[0]).toString(16).padStart(2, "0")).join("") : null;
}
export function BrandEditor({ brand, owner }: { brand: Brand; owner: boolean }) {
  const [b, setB] = useState(brand), [hex, setHex] = useState(brand.color), [logo, setLogo] = useState<string | null>(brand.has_logo ? `/api/logo/${brand.id}?v=${encodeURIComponent(brand.updated_at)}` : null);
  const [found, setFound] = useState<string | null>(null), [bad, setBad] = useState(""), [res, act, busy] = useActionState(saveBrand.bind(null, brand.id), null), [dirty, setDirty] = useState(false);
  const file = useRef<HTMLInputElement>(null), blob = useRef<string | null>(null);
  useEffect(() => { if (res?.ok) setDirty(false); }, [res]);
  useEffect(() => () => { if (blob.current) URL.revokeObjectURL(blob.current); }, []);
  const put = (p: Partial<Brand>) => { setB((o) => ({ ...o, ...p })); setDirty(true); };
  const colour = (c: string) => { setHex(c); setDirty(true); if (isHex(c)) put({ color: c.toLowerCase() }); };
  async function pickLogo(f?: File) {
    setBad(""); setFound(null); if (!f) return;
    if (f.size > 1_000_000) { setBad("Logos can be up to 1 MB."); if (file.current) file.current.value = ""; return; }
    if (blob.current) URL.revokeObjectURL(blob.current);
    const u = blob.current = URL.createObjectURL(f);
    try { const c = await logoColour(u); setLogo(u); setDirty(true); setFound(c); } catch { setBad("That file isn't an image this app can read."); if (file.current) file.current.value = ""; }
  }
  const choose = <K extends "theme" | "font" | "corners">(name: K, label: string, options: Record<string, string>) => <fieldset><legend className="lab">{label}</legend><div className="flex gap-1 rounded-ctl border border-line bg-sunken p-1">{Object.entries(options).map(([v, l]) => <label key={v} className={`flex-1 cursor-pointer rounded-ctl px-3 py-1.5 text-center font-semibold has-focus-visible:outline-2 has-focus-visible:outline-brandink ${b[name] === v ? "bg-card shadow-sm" : "text-mute hover:text-ink"}`}><input type="radio" name={name} value={v} className="sr-only" checked={b[name] === v} onChange={() => put({ [name]: v } as Partial<Brand>)} />{l}</label>)}</div></fieldset>;
  // onSubmit instead of the action prop: React would otherwise reset the chosen options after each save.
  return <form className="grid items-start gap-3 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }}>
    <section className="sheet grid gap-6 p-6">
      <div><label className="lab" htmlFor="bn">Name shown in the dashboard</label><input id="bn" name="name" className="field" maxLength={60} value={b.name} onChange={(e) => put({ name: e.target.value })} /></div>
      <div><p className="lab">Logo</p><div className="flex items-center gap-4"><Mark b={b} logo={logo} size={60} /><div className="flex flex-wrap gap-2"><label className="btn cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-brandink"><Upload size={16} />{logo ? "Replace" : "Upload"}<input ref={file} type="file" name="logo" accept=".png,.jpg,.jpeg,.webp,.svg" className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0])} /></label>{logo && <button type="button" className="btn" onClick={() => { setLogo(null); setFound(null); if (file.current) file.current.value = ""; setDirty(true); }}>Remove</button>}</div></div><input type="hidden" name="removeLogo" value={logo ? "" : "1"} /><p className="hint mt-2">PNG, JPG, WebP or SVG, up to 1 MB. Square works best.</p>{bad && <p role="alert" className="mt-1 font-semibold text-bad">{bad}</p>}
        {found && found !== b.color && <button type="button" className="btn btn-small mt-2" onClick={() => colour(found)}><span className="size-4 rounded-full" style={{ background: found }} />Use the logo&apos;s colour</button>}</div>
      <div><label className="lab" htmlFor="hex">Brand colour</label><div className="flex gap-2"><input type="color" aria-label="Pick a colour" value={b.color} onChange={(e) => colour(e.target.value)} className="h-11 w-14 shrink-0 cursor-pointer rounded-ctl border border-field/70 bg-panel p-1" /><input id="hex" name="color" className="field uppercase" value={hex} maxLength={7} onChange={(e) => colour(e.target.value)} /></div>
        <div className="mt-3 flex flex-wrap gap-1.5">{SWATCHES.map((c) => <button key={c} type="button" aria-label={`Use ${c}`} aria-pressed={b.color === c} onClick={() => colour(c)} className="grid size-[30px] place-items-center rounded-full text-white ring-1 ring-line" style={{ background: c }}>{b.color === c && <Check size={16} />}</button>)}</div><p className="hint mt-2">Text and buttons adjust so they stay readable in any colour.</p></div>
      {choose("theme", "Theme", { light: "Light", dark: "Dark" })}{choose("font", "Font", FONTS)}{choose("corners", "Corners", CORNERS)}
      <div><label className="lab" htmlFor="sup">Support contact (optional)</label><input id="sup" name="support" className="field" maxLength={120} placeholder="help@example.com" value={b.support} onChange={(e) => put({ support: e.target.value })} /><p className="hint mt-1">Shown at the bottom of the menu.</p></div>
      {!owner ? null : b.main ? <input type="hidden" name="powered" value="1" /> : <label className="flex items-center gap-2.5"><input type="checkbox" name="powered" className="size-4 accent-brandink" checked={!!b.powered} onChange={(e) => put({ powered: e.target.checked ? 1 : 0 })} />Show “Powered by BeeVoice”</label>}
      <div className="flex flex-wrap items-center gap-4"><button className="btn btn-main min-h-12 px-7" disabled={busy}>{busy ? "Saving…" : "Save branding"}</button><p role="status" className={`font-semibold ${res?.ok ? "text-good" : "text-bad"}`}>{!busy && !dirty && res?.ok ? res.message : !busy && res && !res.ok ? res.message : ""}</p></div>
    </section>
    <section className="order-first xl:sticky xl:top-0 xl:order-none" aria-label="Preview"><Preview b={b} logo={logo} /></section>
  </form>;
}
function Mark({ b, logo, size }: { b: Brand; logo: string | null; size: number }) {
  const v = brandVars(b);
  // eslint-disable-next-line @next/next/no-img-element
  return logo ? <img src={logo} alt="" className="shrink-0 rounded-[10px] bg-white object-contain p-1" style={{ width: size, height: size }} /> : <span aria-hidden className="grid shrink-0 place-items-center rounded-[10px] font-semibold" style={{ width: size, height: size, background: v["--brand"], color: v["--on-brand"], fontSize: size * 0.38 }}>{initials(b.name)}</span>;
}
function Preview({ b, logo }: { b: Brand; logo: string | null }) {
  return <div data-theme={b.theme} data-font={b.font} style={brandVars(b) as CSSProperties} className="overflow-hidden rounded-box border border-line bg-shell font-sans text-ink">
    <div className="grid sm:grid-cols-[180px_minmax(0,1fr)]"><div className="hidden p-4 sm:block"><div className="flex items-center gap-2.5"><Mark b={b} logo={logo} size={32} /><b className="min-w-0 truncate font-semibold">{b.name || "Name"}</b></div><div className="mt-6 grid gap-1 text-[14px] font-medium">{["Overview", "Calls", "Leads", "Appointments"].map((t, i) => <span key={t} className={`rounded-ctl px-3 py-1.5 ${i ? "text-mute" : "bg-brandsoft text-brandink"}`}>{t}</span>)}</div><div className="mt-8 px-3 text-[12px] text-mute">{b.support && <p className="break-words">Need help? {b.support}</p>}{!b.main && !!b.powered && <p>Powered by BeeVoice</p>}</div></div>
      <div className="m-2 rounded-box border border-line bg-panel p-4 sm:p-5"><div className="stage p-6"><p className="display max-w-[230px] text-[27px] leading-[1.1]">Your receptionist is ready to answer.</p><span className="btn btn-main mt-5"><Phone size={16} />Start a test call</span><div className="absolute -right-6 -bottom-8"><Orb size={130} /></div></div>
        <div className="mt-3 grid grid-cols-2 gap-3">{[["Leads captured", "24"], ["Appointments", "11"]].map(([k, n]) => <div key={k} className="sheet p-4"><p className="text-[14px] text-mute">{k}</p><p className="display mt-2 text-[32px] leading-none">{n}</p></div>)}</div>
        <div className="sheet mt-3 flex items-center justify-between gap-3 p-4"><span><b className="block font-semibold">Example caller</b><span className="text-[14px] text-mute">Asked for an appointment on Monday.</span></span><span className="tag bg-goodsoft text-good">Booked</span></div></div></div></div>;
}
