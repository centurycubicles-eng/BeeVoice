import { run } from "./db";
import { TEMPLATES } from "./templates";
import { addDays, now, today, weekday } from "./time";

export async function insertAgent(industry: keyof typeof TEMPLATES, publish: boolean) {
  const t = TEMPLATES[industry], cfg = JSON.stringify(t.config), at = now().toISOString();
  const id = (await run("INSERT INTO agents (name, industry, draft, published, version, updated_at) VALUES (?,?,?,?,?,?)",
    t.config.agentName, industry, cfg, publish ? cfg : null, publish ? 1 : 0, at)).lastInsertRowid;
  if (publish) await run("INSERT INTO agent_versions (agent_id, version, config, created_at) VALUES (?,1,?,?)", id, cfg, at);
  // Template answers are fictional. Only the built-in demo receptionists get them, never one made for a real customer.
  if (publish) for (const [q, a, hi] of t.faqs) {
    const k = (await run("INSERT INTO knowledge (agent_id, title, kind, created_at) VALUES (?,?,'faq',?)", id, q, at)).lastInsertRowid;
    await run("INSERT INTO chunks (knowledge_id, agent_id, question, answer, answer_hi) VALUES (?,?,?,?,?)", k, id, q, a, hi);
  }
  return id;
}

/** Fictional calls so the dashboard is readable on first run. Every row is flagged sample = 1 and can be cleared in Settings. */
export async function seed() {
  const ids = [await insertAgent("clinic", true), await insertAgent("realestate", true), await insertAgent("education", true)];
  if (process.env.BEEVOICE_NO_SAMPLES) return;
  const people = ["Ritu Malhotra", "Imran Qureshi", "Sunita Yadav", "Joseph Mathew", "Pooja Nair", "Deepak Solanki", "Harpreet Gill", "Ananya Das", "Vikram Joshi", "Lata Pillai"];
  const scripts = [
    { a: 0, o: "booked", s: "neutral", q: "I'd like to see Dr. Meera Sethi tomorrow morning.", r: "Your appointment with Dr. Meera Sethi is confirmed.", m: "Booked an appointment with Dr. Meera Sethi.", req: "Appointment: Dr. Meera Sethi", score: "hot", l: "en" },
    { a: 1, o: "lead", s: "positive", q: "3 BHK chahiye, budget 1.2 crore, Sector 82 mein.", r: "Shukriya, hamari sales team aapko call karegi.", m: "Looking for a 3 BHK in Sector 82, budget 1.2 crore.", req: "3 BHK, 1.2 crore, Sector 82", score: "warm", l: "hing" },
    { a: 0, o: "answered", s: "neutral", q: "क्लिनिक का समय क्या है?", r: "क्लिनिक सोमवार से शनिवार, सुबह 9 बजे से शाम 6 बजे तक खुला है।", m: "Asked about clinic timings. Answered from the knowledge base.", l: "hi" },
    { a: 2, o: "lead", s: "positive", q: "What are the fees for the MBA?", r: "MBA and MCA are ₹1,60,000 a year.", m: "Asked about MBA fees and shared contact details.", req: "MBA", score: "warm", l: "en" },
    { a: 0, o: "transferred", s: "negative", q: "My bill is wrong and nobody is helping me.", r: "I'm sorry about that. I'm connecting you to our team now.", m: "Unhappy about a bill. Transferred to the front desk.", l: "en" },
    { a: 1, o: "booked", s: "positive", q: "Sunday ko site visit karna hai.", r: "Aapki site visit confirm ho gayi hai.", m: "Booked a site visit to Northline Greens.", req: "Site visit: Northline Greens", score: "hot", l: "hing" },
  ];
  const counts = [4, 6, 5, 7, 3, 6, 8, 5, 7, 9, 4, 8, 7, 3];
  let n = 0;
  for (let i = 0; i < counts.length; i++) {
    const count = counts[i];
    const day = addDays(today(), i - 14);
    for (let j = 0; j < count; j++, n++) {
      const x = scripts[(n * 5 + i) % scripts.length], who = people[(n * 3) % people.length], phone = "+9190000" + String(10000 + n * 137).slice(0, 5);
      const start = new Date(`${day}T${String(4 + j).padStart(2, "0")}:${String((n * 17) % 60).padStart(2, "0")}:00Z`), secs = 55 + ((n * 47) % 190);
      const agent = ids[x.a], at = start.toISOString(), named = x.o === "booked" || x.o === "lead";
      const call = (await run(`INSERT INTO calls (agent_id, channel, caller_phone, caller_name, language, status, outcome, summary, sentiment, started_at, ended_at, duration, sample)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`, agent, "phone", phone, named ? who : "", x.l, x.o === "transferred" ? "transferred" : "completed", x.o, x.m, x.s, at, new Date(+start + secs * 1000).toISOString(), secs)).lastInsertRowid;
      await run("INSERT INTO turns (call_id, role, text, kind, created_at) VALUES (?,?,?,?,?)", call, "caller", x.q, "", at);
      await run("INSERT INTO turns (call_id, role, text, kind, created_at) VALUES (?,?,?,?,?)", call, "agent", x.r, "", at);
      if (!named) continue;
      await run("INSERT INTO leads (agent_id, call_id, name, phone, requirement, score, status, created_at, sample) VALUES (?,?,?,?,?,?,?,?,1)",
        agent, call, who, phone, x.req, x.score, n % 3 === 0 ? "contacted" : "new", at);
      if (x.o === "booked" && i > 9) {
        let on = addDays(today(), 1 + (n % 5)); if (weekday(on) === 0) on = addDays(on, 1);
        await run("INSERT INTO appointments (agent_id, call_id, name, phone, resource, starts_at, created_at, sample) VALUES (?,?,?,?,?,?,?,1) ON CONFLICT DO NOTHING",
          agent, call, who, phone, x.a === 0 ? "Dr. Meera Sethi" : "Northline Greens", `${on} ${x.a === 0 ? "10:30" : "12:00"}`, at);
      }
    }
  }
}
