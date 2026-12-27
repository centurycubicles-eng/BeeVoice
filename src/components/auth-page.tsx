import type { CSSProperties, ReactNode } from "react";
import { brandVars, initials, type Brand } from "@/lib/brand";
import { one } from "@/lib/db";
import { Orb } from "./ui";

export async function AuthPage({ brand, title, note, children }: { brand: Brand; title: string; note?: ReactNode; children: ReactNode }) {
  const l = (await one<{ logo: Buffer | Uint8Array | null; logo_type: string }>("SELECT logo, logo_type FROM brands WHERE id = ?", brand.id))!;
  const logoBytes = l.logo ? (Buffer.isBuffer(l.logo) ? l.logo : Buffer.from(l.logo)) : null;
  return <div data-theme={brand.theme} data-font={brand.font} style={brandVars(brand) as CSSProperties} className="grid min-h-screen bg-panel p-3 font-sans text-ink lg:grid-cols-2">
    <div className="stage hidden place-items-center lg:grid"><Orb size={300} /><p className="display absolute inset-x-10 bottom-10 text-[38px] leading-[1.08]">Every call answered, day and night.</p></div>
    <main className="grid content-center justify-items-center px-4 py-12"><div className="w-full max-w-[400px]">
      <div className="mb-10 flex items-center gap-3">{logoBytes
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={`data:${l.logo_type};base64,${logoBytes.toString("base64")}`} alt="" className="size-11 rounded-[10px] bg-white object-contain p-1" /> : <span aria-hidden className="grid size-11 place-items-center rounded-[10px] bg-brand font-semibold text-onbrand">{initials(brand.name)}</span>}<b className="text-[18px] font-semibold">{brand.name}</b></div>
      <h1>{title}</h1>{note && <p className="mt-2 text-mute">{note}</p>}<div className="mt-8">{children}</div>
      {!brand.main && !!brand.powered && <p className="mt-10 text-[13px] text-mute">Powered by BeeVoice</p>}</div></main></div>;
}
