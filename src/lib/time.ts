// Business time is India Standard Time. Appointments are stored as local "YYYY-MM-DD HH:MM" strings.
const IST = 330 * 60_000;
let fixed: Date | null = null;
export const setNowForTests = (d: Date | null) => { fixed = d; };
export const now = () => fixed ?? new Date();
export const istString = (d: Date = now()) => new Date(d.getTime() + IST).toISOString().slice(0, 16).replace("T", " ");
export const today = () => istString().slice(0, 10);
export const addDays = (date: string, n: number) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekday = (date: string) => new Date(date + "T00:00:00Z").getUTCDay();
export const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function time12(t: string) {
  const m = toMin(t); const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export function dateLabel(date: string, hi = false) {
  return new Intl.DateTimeFormat(hi ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(date + "T00:00:00Z"));
}
export const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(date.slice(0, 10) + "T00:00:00Z"));
export const stamp = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
