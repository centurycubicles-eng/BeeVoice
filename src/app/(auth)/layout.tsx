import "@/app/base";
import type { Metadata } from "next";
import type { ReactNode } from "react";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in", icons: "/mark.svg", robots: { index: false } };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
