import "@/app/base";
import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { Dock, Me, Nav, Switcher } from "@/components/nav";
import { brandVars } from "@/lib/brand";
import { listBrands, workspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { brand } = await workspace();
  return { title: { default: brand.name, template: `%s | ${brand.name}` }, description: "AI receptionist dashboard", icons: brand.has_logo ? `/api/logo/${brand.id}?v=${encodeURIComponent(brand.updated_at)}` : "/mark.svg" };
}
export default async function Layout({ children }: { children: ReactNode }) {
  const { brand, user, owner } = await workspace();
  return <html lang="en" data-theme={brand.theme} data-font={brand.font} style={brandVars(brand) as CSSProperties}><body className="lg:grid lg:h-screen lg:grid-cols-[248px_minmax(0,1fr)] lg:overflow-hidden">
    <aside className="flex flex-col gap-5 px-4 pt-4 lg:overflow-y-auto lg:py-5 print:hidden">
      <Switcher brand={brand} brands={owner ? await listBrands() : null} />
      <div className="hidden lg:block"><Nav role={user.role} /></div>
      <div className="mt-auto hidden lg:block"><div className="mb-4 px-3 text-[13px] text-mute">{brand.support && <p className="break-words">Need help? {brand.support}</p>}{!brand.main && !!brand.powered && <p>Powered by BeeVoice</p>}</div><Me name={user.name} role={user.role} /></div>
    </aside>
    <div className="lg:min-h-0 lg:py-3 lg:pr-3"><main className="min-w-0 bg-panel px-4 pt-6 pb-32 sm:px-8 lg:h-full lg:overflow-y-auto lg:rounded-box lg:border lg:border-line lg:px-10 lg:pt-10 lg:pb-12"><div className="mx-auto max-w-[1240px]">{children}</div></main></div>
    <Dock role={user.role} name={user.name} />
  </body></html>;
}
