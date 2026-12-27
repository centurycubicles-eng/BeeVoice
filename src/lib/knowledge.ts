import { all, db, iso } from "./db";
import { hasDevanagari, words } from "./lang";

// Common caller words in Hindi, Hinglish and English mapped to one term, so an English document can answer a Hindi question.
const SYN: Record<string, string> = {};
([
  ["fee", "fees price prices cost costs charge charges rate rates paisa paise kharcha daam keemat फीस शुल्क पैसा पैसे खर्चा कीमत दाम चार्ज"],
  ["timing", "timings time hours open opening close closing samay khula khulta khulte band समय टाइम टाइमिंग खुला खुलता खुलते बंद"],
  ["address", "location located where kahan kaha pata जगह पता कहाँ कहां एड्रेस लोकेशन"],
  ["insurance", "insured tpa cashless mediclaim bima बीमा इंश्योरेंस कैशलेस"],
  ["parking", "park पार्किंग"], ["report", "reports रिपोर्ट"], ["test", "tests lab diagnostic diagnostics janch jaanch जांच जाँच टेस्ट लैब"],
  ["package", "packages checkup पैकेज चेकअप"], ["loan", "loans finance emi लोन कर्ज"], ["possession", "ready handover पजेशन कब्जा"],
  ["admission", "admissions dakhila enrol enroll दाखिला एडमिशन प्रवेश"], ["hostel", "accommodation हॉस्टल छात्रावास"],
  ["scholarship", "scholarships chhatravritti छात्रवृत्ति स्कॉलरशिप"], ["course", "courses program programs programme कोर्स"],
  ["placement", "placements job jobs naukri प्लेसमेंट नौकरी"], ["amenity", "amenities facilities facility suvidha सुविधा सुविधाएं"],
  ["doctor", "doctors dr daktar डॉक्टर"], ["emergency", "इमरजेंसी आपातकालीन"], ["cancel", "cancellation refund कैंसिल"],
  ["eligibility", "eligible योग्यता पात्रता"],
] as const).forEach(([k, v]) => v.split(" ").forEach((w) => (SYN[words(w)[0]] = k)));

const STOP = new Set(("a an the is are was be of for to in on at and or with do does did you your i me my we our it this that there what whats how when which who can could would will " +
  "tell about please much many have has any get want need know kya hai hain ka ki ke ko se me mein aap aapka aapki aapke kitna kitni kitne kab kaun kaise batao bataiye hoga hota hoti mujhe koi bhi ji " +
  "क्या है हैं का की के को से में आप आपका आपकी आपके कितना कितनी कितने कब कौन कैसे बताइए बताओ होगा होता होती मुझे कोई भी जी और पर").split(" ").flatMap(words));

const stem = (w: string) => (/^[a-z]{5,}s$/.test(w) && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const terms = (s: string) => [...new Set(words(s).filter((w) => !STOP.has(w)).map((w) => SYN[w] ?? SYN[stem(w)] ?? stem(w)))];

type Chunk = { id: number; question: string; answer: string; answer_hi: string; title: string };
export type Hit = { score: number; answer: string; answerHi: string; title: string };

export function searchKnowledge(agentId: number, query: string, limit = 3): Hit[] {
  const rows = all<Chunk>("SELECT c.id, c.question, c.answer, c.answer_hi, k.title FROM chunks c JOIN knowledge k ON k.id = c.knowledge_id WHERE c.agent_id = ?", agentId);
  const q = terms(query);
  if (!rows.length || !q.length) return [];
  const docs = rows.map((r) => ({ r, q: new Set(terms(r.question)), a: new Set(terms(r.answer)) }));
  const idf = (t: string) => Math.log(1 + rows.length / (0.5 + docs.filter((d) => d.q.has(t) || d.a.has(t)).length));
  const total = q.reduce((s, t) => s + idf(t), 0);
  return docs.map(({ r, q: dq, a }) => {
    const score = q.reduce((s, t) => s + (dq.has(t) ? idf(t) : a.has(t) ? idf(t) * (r.question ? 0.7 : 0.95) : 0), 0) / total;
    return { score, answer: r.question ? r.answer : excerpt(r.answer, q), answerHi: r.answer_hi, title: r.title };
  }).filter((h) => h.score > 0.2).sort((x, y) => y.score - x.score).slice(0, limit);
}

/** Picks the most relevant sentence of a document chunk, plus the next one if short enough to say aloud. */
function excerpt(text: string, q: string[]) {
  const s = text.split(/(?<=[.!?।])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  let best = 0, bestScore = -1;
  s.forEach((x, i) => { const t = new Set(terms(x)); const n = q.filter((w) => t.has(w)).length; if (n > bestScore) { best = i; bestScore = n; } });
  const pair = [s[best], s[best + 1]].filter(Boolean).join(" ");
  return (pair.length <= 260 ? pair : s[best]).slice(0, 400);
}

export function splitText(text: string, size = 600): string[] {
  const parts = text.replace(/\r/g, "").split(/\n\s*\n|(?<=[.!?।])\s+/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean)
    .flatMap((p) => (p.length > size ? p.match(new RegExp(`.{1,${size}}(?:\\s|$)|.{1,${size}}`, "gs"))! : [p]));
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && out[out.length - 1].length + p.length < size) out[out.length - 1] += " " + p.trim();
    else out.push(p.trim());
  }
  return out;
}

export function addFaq(agentId: number, question: string, answer: string, answerHi = "") {
  db().transaction(() => {
    const k = db().prepare("INSERT INTO knowledge (agent_id, title, kind, source, created_at) VALUES (?,?,?,?,?)").run(agentId, question, "faq", "", iso());
    db().prepare("INSERT INTO chunks (knowledge_id, agent_id, question, answer, answer_hi) VALUES (?,?,?,?,?)").run(k.lastInsertRowid, agentId, question, answer, answerHi);
  })();
}
export function addDocument(agentId: number, title: string, kind: "file" | "website" | "text", source: string, text: string) {
  const chunks = splitText(text);
  if (!chunks.length) throw new Error("No readable text was found. Scanned PDFs need to be converted to text first.");
  db().transaction(() => {
    const k = db().prepare("INSERT INTO knowledge (agent_id, title, kind, source, created_at) VALUES (?,?,?,?,?)").run(agentId, title, kind, source, iso());
    const ins = db().prepare("INSERT INTO chunks (knowledge_id, agent_id, answer, answer_hi) VALUES (?,?,?,?)");
    for (const c of chunks) ins.run(k.lastInsertRowid, agentId, c, hasDevanagari(c) ? c : "");
  })();
  return chunks.length;
}
