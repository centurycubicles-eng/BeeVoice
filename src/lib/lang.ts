import { isRegional, REGIONAL, REGIONS } from "./languages";
import type { Lang } from "./types";
import { addDays, fromMin, today, toMin, weekday } from "./time";

const HING = new Set(("mujhe muje mera meri mere hai hain hoon hun kya kab kahan kaha kitna kitni kitne kaise kaun chahiye chahie karna karni karwana " +
  "karwani haan nahi nahin ji aap aapka aapki kal parso aaj baje subah shaam sham dopahar hum humein hume ke ki ka se ko mein milna dikhana dikhani " +
  "batao bataiye bataye dijiye koi bhi theek thik sakta sakte sakti namaste shukriya dhanyavaad naam bukhar dard").split(" "));

export const hasDevanagari = (s: string) => /[\u0900-\u0963\u0966-\u097F]/.test(s); // not the full stop ।, which other Indian scripts share

/** Lower-cases, converts Devanagari digits, strips nukta and punctuation; keeps ":" and "." inside numbers. */
export function norm(s: string) {
  return s.normalize("NFD").replace(/[\u093C\u0300-\u036f]/g, "").normalize("NFC").toLowerCase()
    .replace(/[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g, (d) => String((d.charCodeAt(0) - 0x66) % 0x80)) // every Indian script puts its zero at the same place in its block
    .replace(/['’]/g, "")
    .replace(/[:.](?!\d)|(?<!\d)[:.]/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}:.+₹\s]/gu, " ").replace(/\s+/g, " ").trim();
}
export const words = (s: string) => norm(s).split(" ").filter(Boolean);

/** Whole-word (or whole-phrase) match that also works for Devanagari, where \b does not. */
export function hasAny(text: string, list: string | string[]) {
  const t = ` ${norm(text)} `;
  return (typeof list === "string" ? list.split(",") : list).some((w) => { const k = norm(w); return !!k && t.includes(` ${k} `); });
}

const MARATHI = "आहे,आहेत,नाही,मला,माझे,माझं,माझा,पाहिजे,हवी,हवे,हवा,उद्या,कसे,काय,तुमचे,तुमचा,आणि,करायची,करायचे,होय,सांगा".split(",");
/** `heard` is the language reported by speech recognition, used to tell Marathi and Hindi apart. */
export function detectLang(text: string, current: Lang, allowed: Lang[] = ["en", "hi", "hing"], heard?: string): Lang {
  const hindi = allowed.includes("hi");
  if (hasDevanagari(text)) {
    if (!allowed.includes("mr")) return hindi ? "hi" : current;
    if (!hindi || heard === "mr-IN" || hasAny(text, MARATHI)) return "mr";
    return heard === "hi-IN" || current !== "mr" ? "hi" : "mr";
  }
  const own = REGIONS.find((r) => r !== "mr" && REGIONAL[r].script.test(text));
  if (own) return allowed.includes(own) ? own : current;
  if (!hindi) return isRegional(current) && words(text).filter((x) => /^[a-z]+$/.test(x)).length < 4 ? current : "en";
  const w = words(text);
  const h = w.filter((x) => HING.has(x)).length;
  if (h >= 2 || (h === 1 && w.length <= 4 && current !== "en")) return "hing";
  if (h === 1 && w.length <= 6 && !hasAny(text, "hi,hello,the,is,my")) return "hing";
  if (h === 0 && w.filter((x) => /^[a-z]+$/.test(x)).length >= 4) return "en";
  return current;
}

const NUM: Record<string, number> = {};
const addNums = (s: string) => s.split(" ").forEach((g, i) => g.split("/").forEach((w) => (NUM[norm(w)] = i)));
addNums("zero/oh one two three four five six seven eight nine ten eleven twelve");
addNums("shunya/शून्य/ज़ीरो/जीरो ek/एक/वन do/दो/टू teen/तीन/थ्री char/chaar/चार/फोर paanch/panch/पांच/पाँच/फाइव chhe/chah/che/छह/छः/छे/सिक्स saat/सात/सेवन aath/आठ/एट nau/नौ/नाइन das/dus/दस gyarah/ग्यारह barah/बारह");

export function parsePhone(text: string): string | null {
  const w = words(text);
  let digits = "", plus = false;
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    if (/^\+?\d+$/.test(x)) { if (x[0] === "+") plus = true; digits += x.replace("+", ""); }
    else if ((x === "double" || x === "triple" || x === "डबल" || x === "ट्रिपल") && w[i + 1]) {
      const n = /^\d$/.test(w[i + 1]) ? w[i + 1] : NUM[w[i + 1]] !== undefined ? String(NUM[w[i + 1]]) : "";
      digits += n.repeat(x === "double" || x === "डबल" ? 2 : 3); i++;
    } else if (NUM[x] !== undefined && NUM[x] < 10) digits += NUM[x];
  }
  const local = digits.replace(/^(?:0091|91|0)(?=[6-9]\d{9}$)/, "");
  if (/^[6-9]\d{9}$/.test(local)) return "+91" + local;
  if (plus && digits.length >= 8 && digits.length <= 15) return "+" + digits;
  return null;
}

const NOT_NAME = "yes,no,haan,nahi,hello,ok,okay,हाँ,हां,नहीं,what,why,kya,क्या";
export function parseName(text: string): string | null {
  let t = text.trim().replace(/[.!?,।]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/^(?:(?:hi|hello|yes|ok|okay|sure|haan|ji|हाँ|हां|जी)\s+)+(?=\S+)/iu, "");
  t = t.replace(/^(?:my name is|this is|i am|i'm|it's|it is|name is|mera naam|mera name|naam|main|मेरा नाम|नाम|मैं)\s+/iu, "");
  t = t.replace(/\s+(?:hai|hoon|hun|here|speaking|bol raha hoon|bol rahi hoon|है|हूँ|हूं|बोल रहा हूँ|बोल रही हूँ)$/iu, "").trim();
  const w = t.split(" ");
  if (!t || w.length > 4 || /\d/.test(t) || !/^[\p{L}\p{M}\s'-]+$/u.test(t) || t.length < 2 || hasAny(t, NOT_NAME)) return null;
  return w.map((x) => x[0].toUpperCase() + x.slice(1)).join(" ");
}

const MONTHS = ["january,jan,जनवरी", "february,feb,फरवरी", "march,mar,मार्च", "april,apr,अप्रैल", "may,मई", "june,jun,जून", "july,jul,जुलाई",
  "august,aug,अगस्त", "september,sep,sept,सितंबर,सितम्बर", "october,oct,अक्टूबर", "november,nov,नवंबर,नवम्बर", "december,dec,दिसंबर,दिसम्बर"];
const DAYS = ["sunday,sun,ravivar,itvaar,itwar,रविवार,संडे", "monday,mon,somvar,somwar,सोमवार,मंडे", "tuesday,tue,mangalvar,mangalwar,मंगलवार,ट्यूज़डे",
  "wednesday,wed,budhvar,budhwar,बुधवार,वेडनसडे", "thursday,thu,guruvar,guruwar,गुरुवार,थर्सडे", "friday,fri,shukravar,shukrawar,शुक्रवार,फ्राइडे",
  "saturday,sat,shanivar,shaniwar,शनिवार,सैटरडे"];

export function parseDate(text: string): string | null {
  const t = norm(text), base = today();
  if (hasAny(t, "day after tomorrow,parso,parson,परसों,परसो")) return addDays(base, 2);
  if (hasAny(t, "tomorrow,kal,कल,टुमारो")) return addDays(base, 1);
  if (hasAny(t, "today,aaj,आज,टुडे")) return base;
  for (let m = 0; m < 12; m++) {
    if (!hasAny(t, MONTHS[m])) continue;
    const alt = MONTHS[m].split(",").map(norm).join("|");
    const r = t.match(new RegExp(`(?:^| )(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (?:${alt})(?= |$)`)) ?? t.match(new RegExp(`(?:^| )(?:${alt}) (\\d{1,2})(?:st|nd|rd|th)?(?= |$)`));
    if (r) return build(+base.slice(0, 4), m + 1, +r[1], "year");
  }
  const tarikh = t.match(/(\d{1,2}) (?:tarikh|taareekh|tareekh|तारीख)/) ?? t.match(/(?:^| )(\d{1,2})(?:st|nd|rd|th)(?= |$)/);
  if (tarikh) return build(+base.slice(0, 4), +base.slice(5, 7), +tarikh[1], "month");
  for (let d = 0; d < 7; d++) if (hasAny(t, DAYS[d])) return addDays(base, ((d - weekday(base) + 7) % 7) || 7);
  return null;

  function build(y: number, m: number, d: number, roll: "year" | "month"): string | null {
    const make = () => {
      const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const parsed = new Date(s + "T00:00:00Z");
      return !isNaN(+parsed) && parsed.toISOString().slice(0, 10) === s ? s : null;
    };
    const s = make();
    if (s && s < base) { if (roll === "year") y++; else if (++m > 12) { m = 1; y++; } return make(); }
    return s;
  }
}

const AM = "am,a.m,morning,subah,सुबह", PM = "pm,p.m,afternoon,evening,night,noon,shaam,sham,dopahar,raat,शाम,दोपहर,रात";
export const parsePart = (t: string): "am" | "pm" | null => (hasAny(t, AM) ? "am" : hasAny(t, PM) ? "pm" : null);

/** `bare` lets a lone number count as a time, which is only safe right after asking for one. */
export function parseTime(text: string, open: string, bare = false): string | null {
  const t = norm(text).replace(/(\d)(am|pm)\b/g, "$1 $2");
  const w = t.split(" ").map((x) => (NUM[x] !== undefined ? String(NUM[x]) : x)).join(" ");
  const part = parsePart(t);
  let half = 0;
  let r = w.match(/(?:^| )(\d{1,2})[:.](\d{2})(?= |$)/) ?? w.match(/(?:^| )(\d{1,2}) ?(?:am|pm|baje|बजे|o ?clock|oclock)(?= |$)/) ??
    w.match(/(?:^| )(?:at|by|around|subah|shaam|sham|dopahar|सुबह|शाम|दोपहर) (\d{1,2})(?= |$)/);
  if (!r && bare) r = w.match(/(?:^| )(\d{1,2})(?= |$)/);
  if (!r) return hasAny(t, "noon") ? "12:00" : null;
  if (hasAny(t, "sadhe,saadhe,साढ़े,half past")) half = 30;
  let h = +r[1]; const m = r[2] ? +r[2] : half;
  if (h > 23 || m > 59) return null;
  if (part === "pm" && h < 12) h += 12;
  else if (part === "am" && h === 12) h = 0;
  else if (!part && h < 12 && h * 60 + m < toMin(open)) h += 12;
  return fromMin(h * 60 + m);
}

export const isYes = (t: string) => hasAny(t, "yes,yeah,yep,yup,sure,ok,okay,correct,right,please do,confirm,haan,han,ha,haanji,ji,theek hai,thik hai,sahi,bilkul,kar do,kar dijiye,हाँ,हां,जी,ठीक है,सही,बिल्कुल,कर दो,कर दीजिए,ओके,यस");
export const isNo = (t: string) => hasAny(t, "no,nope,not,dont,nahi,nahin,na,mat,galat,नहीं,नही,ना,मत,गलत,नो");
export const isQuestion = (t: string) => hasAny(t, "what,whats,how,when,where,which,who,do you,is there,are there,is it,are you,does,tell me,kya,kitna,kitni,kitne,kab,kahan,kaha,kaun,kaise,batao,bataiye,क्या,कितना,कितनी,कितने,कब,कहाँ,कहां,कौन,कैसे,बताइए,बताओ");
