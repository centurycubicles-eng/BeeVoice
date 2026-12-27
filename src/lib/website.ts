import dns from "node:dns/promises";
import net from "node:net";

const isPrivate = (ip: string) => net.isIPv6(ip)
  ? /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip)
  : /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);

export async function checkPublic(u: URL) {
  if (!/^https?:$/.test(u.protocol)) throw new Error("Enter a web address that starts with https://");
  const found = await dns.lookup(u.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => { throw new Error(`Could not find ${u.hostname}`); });
  if (found.some((a) => isPrivate(a.address))) throw new Error("Private network addresses can't be used");
}
export async function fetchPage(address: string) {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(address) ? address : "https://" + address); } catch { throw new Error("That web address isn't valid"); }
  for (let hop = 0; hop < 4; hop++) {
    await checkPublic(u);
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; BeeVoice)" } });
    const to = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && to) { u = new URL(to, u); continue; }
    if (!r.ok) throw new Error(`The website answered with error ${r.status}`);
    if (!/text\/(html|plain)/.test(r.headers.get("content-type") ?? "")) throw new Error("That address isn't a web page. Upload files instead.");
    const html = (await r.text()).slice(0, 3_000_000);
    return { url: u.href, title: decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? u.hostname).trim() || u.hostname, text: strip(html) };
  }
  throw new Error("The website redirected too many times");
}
const decode = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
  return ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—", apos: "'" } as Record<string, string>)[e] ?? m;
});
export const strip = (h: string) => decode(h.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|svg|nav|footer|head)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<\/(p|div|li|h\d|tr|section|article)>|<br\s*\/?>/gi, "\n\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\s*\n\s*\n\s*/g, "\n\n").trim();
