import net from "node:net";
export type Mail = { from: string; to: string; raw: string; text: string; html: string; head: string };
/** A tiny mail server for tests. `refuse` may return a reply code to turn a recipient away. */
export function fakeSmtp(refuse: (to: string) => string | null = () => null) {
  const mails: Mail[] = [], logins: string[] = [];
  const server = net.createServer((s) => {
    let buf = "", data: string | null = null, from = "", to = ""; s.on("error", () => {}); s.write("220 test\r\n");
    s.on("data", (d) => { buf += d.toString("utf8"); let i: number;
      while ((i = buf.indexOf("\r\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data !== null) { if (l === ".") { mails.push(parse(from, to, data)); data = null; s.write("250 ok\r\n"); } else data += (l.startsWith("..") ? l.slice(1) : l) + "\r\n"; continue; }
        const u = l.toUpperCase();
        if (u.startsWith("EHLO")) s.write("250-test\r\n250 AUTH PLAIN\r\n"); else if (u.startsWith("AUTH PLAIN")) { const [, user, pass] = Buffer.from(l.slice(11), "base64").toString().split("\0"); logins.push(user); s.write(pass === "right" ? "235 ok\r\n" : "535 no\r\n"); }
        else if (u.startsWith("MAIL")) { from = l; s.write("250 ok\r\n"); } else if (u.startsWith("RCPT")) { to = l.match(/<(.*)>/)![1]; s.write((refuse(to) ?? "250 ok") + "\r\n"); }
        else if (u === "DATA") { data = ""; s.write("354 go\r\n"); } else if (u === "QUIT") { s.write("221 bye\r\n"); s.end(); } else s.write("250 ok\r\n"); } });
  });
  return { server, mails, logins, listen: () => new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as net.AddressInfo).port))) };
}
function parse(from: string, to: string, raw: string): Mail {
  const part = (type: string) => { const p = raw.split(/\r\n--[^\r\n]+\r\n/).find((x) => new RegExp(`^Content-Type: ${type}`, "im").test(x.split("\r\n\r\n")[0])); if (!p) return ""; const [h, ...b] = p.split("\r\n\r\n"), body = b.join("\r\n\r\n");
    return /base64/i.test(h) ? Buffer.from(body.split("\r\n--")[0], "base64").toString() : /quoted-printable/i.test(h) ? Buffer.from(body.split("\r\n--")[0].replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16))), "latin1").toString("utf8") : body; };
  return { from, to, raw, head: raw.split("\r\n\r\n")[0].replace(/\r\n[ \t]/g, " "), text: part("text/plain"), html: part("text/html") };
}
