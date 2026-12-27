import { findBooking, nextOpenDay, slotsFor, suggest } from "./booking";
import type { Desk } from "./actions-desk";
import { searchKnowledge } from "./knowledge";
import { hasAny, isNo, isQuestion, isYes, norm, parseDate, parseName, parsePart, parsePhone, parseTime, words } from "./lang";
import type { Lang, Question } from "./types";
import { whatsappReady } from "./whatsapp";
import { addDays, dateLabel, time12, today } from "./time";

export type State = {
  lang: Lang; flow: null | "book" | "lead" | "callback" | "change"; pending: string | null;
  slots: Record<string, string>; resource?: string; date?: string; time?: string; part?: "am" | "pm" | null; offered?: string[];
  mode?: "cancel" | "move"; targetId?: number; misses: number; topic?: string; done?: boolean;
};
export const newState = (lang: Lang, phone = ""): State => ({ lang, flow: null, pending: null, slots: phone ? { phone } : {}, misses: 0 });

const CHANGE = "cancel,reschedule,change my appointment,change my booking,postpone,cancel karna,cancel karni,badalna,कैंसिल,रद्द,रीशेड्यूल,बदलना,बदलनी";
const MOVE = "reschedule,change,postpone,move,badalna,रीशेड्यूल,बदलना,बदलनी";
const BOOK = "book,booking,appointment,appointments,schedule,site visit,visit,counselling,counseling,see a doctor,see dr,see the doctor,slot,slots,milna,dikhana,dikhani,doctor chahiye,अपॉइंटमेंट,अपॉइन्टमेंट,अप्वाइंटमेंट,अपॉइंटमेन्ट,बुक,बुकिंग,मिलना,दिखाना,विजिट,साइट विजिट,काउंसलिंग";
const LEAD = "interested,looking for,looking to buy,buy,purchase,property,flat,flats,apartment,house,home,bhk,plot,office space,shop,invest,admission,course,enrol,enroll,join,ghar,makan,khareedna,dakhila,फ्लैट,घर,मकान,खरीदना,प्रॉपर्टी,एडमिशन,दाखिला,कोर्स,बीएचके";
const BYE = "bye,goodbye,thats all,that is all,nothing else,no thanks,no thank you,bas itna hi,bas,alvida,अलविदा,बस,बस इतना ही,बाय";
const THANKS = "thanks,thank you,shukriya,dhanyavaad,dhanyavad,धन्यवाद,शुक्रिया,थैंक यू";
const ANY = "any,anyone,anybody,whoever,koi bhi,कोई भी";
const HELLO = "hi,hello,hey,namaste,namaskar,नमस्ते,नमस्कार,हेलो,हैलो";

/** Scripted receptionist. Works offline, never states a fact that is not in the knowledge base. */
export async function rulesTurn(desk: Desk, st: State, input: string): Promise<string> {
  const { cfg, agentId } = desk; // st.lang is already set to the language of this sentence
  const L = (en: string, hi: string, hing: string) => (st.lang === "hi" ? hi : st.lang === "hing" ? hing : en);
  const say = (pending: string | null, text: string) => { st.pending = pending; return text; };
  const day = (d: string) => (d === today() ? L("today", "आज", "aaj") : d === addDays(today(), 1) ? L("tomorrow", "कल", "kal") : dateLabel(d, st.lang === "hi"));
  const noun = L(cfg.bookingNoun, ({ appointment: "अपॉइंटमेंट", "site visit": "साइट विजिट", "counselling session": "काउंसलिंग" } as Record<string, string>)[cfg.bookingNoun] ?? "बुकिंग", cfg.bookingNoun);
  const list = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} ${L("or", "या", "ya")} ${x[x.length - 1]}`);
  const more = () => L("Is there anything else I can help with?", "क्या मैं और कोई मदद कर दूँ?", "Aur koi help chahiye?");
  const reset = () => { st.flow = null; st.resource = st.date = st.time = undefined; st.offered = undefined; st.part = null; st.mode = undefined; st.targetId = undefined; };

  if (cfg.emergencyKeywords && hasAny(input, cfg.emergencyKeywords)) {
    await desk.flag("Possible emergency mentioned by caller");
    const moved = await desk.transfer("Possible emergency");
    if (!moved) reset();
    return say(null, L("This may be an emergency. Please call 112, or 108 for an ambulance, right away.", "यह इमरजेंसी हो सकती है। कृपया तुरंत 112 पर, या एम्बुलेंस के लिए 108 पर कॉल करें।", "Yeh emergency ho sakti hai. Please turant 112 par, ya ambulance ke liye 108 par call karein.")
      + (moved ? " " + L("I'm also connecting you to our staff now.", "मैं आपको अभी हमारे स्टाफ से भी जोड़ रही हूँ।".replace("रही हूँ", cfg.voice === "male" ? "रहा हूँ" : "रही हूँ"), "Main aapko abhi hamare staff se bhi connect kar raha hoon.".replace("raha", cfg.voice === "male" ? "raha" : "rahi")) : ""));
  }
  if (hasAny(input, cfg.transferKeywords)) {
    if (await desk.transfer("Caller asked for a person")) return say(null, L("Of course. I'm connecting you to our team now.", "ज़रूर, आपको अभी हमारी टीम से जोड़ा जा रहा है।", "Zaroor, aapko abhi hamari team se connect kiya ja raha hai."));
    reset(); st.flow = "callback"; st.topic = "Asked to speak to a person";
    return L("Nobody is free to take the call right now, so I'll arrange a call back. ", "अभी कोई उपलब्ध नहीं है, इसलिए मैं कॉल बैक तय कर देती हूँ। ".replace("देती", cfg.voice === "male" ? "देता" : "देती"), "Abhi koi available nahi hai, isliye call back arrange ho jayega. ") + (await contact());
  }

  const change = hasAny(input, CHANGE);
  if (st.pending) {
    if (change && st.flow !== "change") { reset(); return startChange(); }
    return handlePending(st.pending);
  }
  return route();

  async function route(): Promise<string> {
    if (change) return startChange();
    const book = hasAny(input, BOOK), q = isQuestion(input);
    const hits = await searchKnowledge(agentId, input), top = hits[0];
    if (q && top && top.score >= 0.5) return (await answer(top)) + " " + (st.pending = null, followUp());
    if (book && !(q && top && top.score >= 0.6)) return startBook();
    if (hasAny(input, BYE) || (hasAny(input, THANKS) && st.done)) return bye();
    if (hasAny(input, THANKS)) return say("more", L("You're welcome. ", "आपका स्वागत है। ", "Aapka swagat hai. ") + more());
    if (cfg.questions.length && (hasAny(input, LEAD) || (cfg.industry === "realestate" && isYes(input)))) { st.flow = "lead"; prefill(); return nextLead(); }
    if (top && top.score >= 0.45) return (await answer(top)) + " " + followUp();
    if (matchResource() || parseDate(input)) return startBook();
    if (hasAny(input, HELLO) && words(input).length <= 4) return L("Hello! How can I help you?", "नमस्ते! मैं आपकी क्या मदद करूँ?", "Namaste! Main aapki kya help karoon?");
    return unknown();
  }

  async function answer(h: { answer: string; answerHi: string; title: string }) {
    await desk.answered(h.title); st.misses = 0; st.done = true;
    return st.lang === "hi" && h.answerHi ? h.answerHi : h.answer;
  }
  function followUp() {
    if (st.pending) return "";
    if (cfg.resources.length) return say("offer", L(`Would you like to book a ${cfg.bookingNoun}?`.replace("a appointment", "an appointment"), `क्या आप ${noun} बुक करना चाहेंगे?`, `Kya aap ${noun} book karna chahenge?`));
    return say("more", more());
  }
  function unknown() {
    if (++st.misses === 1 && words(input).length <= 2) return say(null, L("Sorry, I didn't catch that. Could you say it again?", "माफ़ कीजिए, मैं समझ नहीं पाई। क्या आप दोबारा कहेंगे?".replace("पाई", cfg.voice === "male" ? "पाया" : "पाई"), "Sorry, samajh nahi aaya. Kya aap dobara bolenge?"));
    st.topic = input;
    return say("callback", L("I don't have confirmed information on that. Would you like our team to call you back?", "इस बारे में मेरे पास पक्की जानकारी नहीं है। क्या हमारी टीम आपको कॉल करे?", "Iske baare mein mere paas confirmed information nahi hai. Kya hamari team aapko call back kare?"));
  }
  function bye() {
    desk.hangup();
    return say(null, L(`Thank you for calling ${cfg.businessName}. Goodbye!`, `${cfg.businessName} में कॉल करने के लिए धन्यवाद। नमस्ते!`, `${cfg.businessName} mein call karne ke liye shukriya. Namaste!`));
  }

  // ---- shared contact capture ----
  function askName() { return say("name", L("May I have your name, please?", "कृपया अपना नाम बताइए।", "Aapka naam kya hai?")); }
  function askPhone() { return say("phone", L("What's the best 10-digit mobile number to reach you on?", "कृपया अपना 10 अंकों का मोबाइल नंबर बताइए।", "Aapka 10 digit mobile number kya hai?")); }
  async function contact(): Promise<string> { return !st.slots.name ? askName() : !st.slots.phone ? askPhone() : proceed(); }
  async function proceed(): Promise<string> {
    if (st.flow === "book") return nextBook();
    if (st.flow === "lead") return nextLead();
    if (st.flow === "change") return nextChange();
    if (st.flow === "callback") {
      if (!st.slots.name || !st.slots.phone) return contact();
      await desk.saveLead({ name: st.slots.name, phone: st.slots.phone, requirement: `Call back: ${st.topic ?? "general enquiry"}`, score: "warm" });
      reset(); st.done = true;
      return say("more", L(`Thank you, ${st.slots.name}. Our team will call you back. `, `धन्यवाद ${st.slots.name}। हमारी टीम आपको कॉल करेगी। `, `Shukriya ${st.slots.name}. Hamari team aapko call karegi. `) + more());
    }
    return route();
  }

  // ---- lead qualification ----
  function prefill() {
    const t = norm(input);
    const put = (k: string, v?: string) => { if (v && !st.slots[k] && cfg.questions.some((q) => q.key === k)) st.slots[k] = v.trim(); };
    const bhk = t.match(/(\d)\s*(?:bhk|bedroom|बीएचके)/);
    put("bhk", bhk ? `${bhk[1]} BHK` : hasAny(t, "commercial,shop,office,दुकान,कमर्शियल") ? "Commercial" : undefined);
    const b = t.match(/(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr|लाख|करोड़|करोड)(?= |$)/);
    put("budget", b ? `${b[1]} ${/^(cr|क)/.test(b[2]) ? "crore" : "lakh"}` : undefined);
    put("location", t.match(/(?:sector|सेक्टर) ?\d+/)?.[0]);
    put("course", t.match(/(?:^| )(mba|mca|bca|bba|b ?com|एमबीए|एमसीए|बीसीए|बीबीए)(?= |$)/)?.[1]?.toUpperCase());
  }
  async function nextLead(): Promise<string> {
    const q = cfg.questions.find((x) => !st.slots[x.key]);
    if (q) return say("q:" + q.key, ask(q));
    if (!st.slots.name || !st.slots.phone) return contact();
    const details = Object.fromEntries(cfg.questions.map((x) => [x.label, st.slots[x.key]]));
    const vague = Object.values(details).filter((v) => hasAny(v, "not sure,dont know,pata nahi,पता नहीं")).length;
    await desk.saveLead({ name: st.slots.name, phone: st.slots.phone, requirement: Object.values(details).join(", "), details, score: vague ? "cold" : "warm" });
    reset(); st.done = true;
    const thanks = L(`Thank you, ${st.slots.name}. I've noted your requirement. `, `धन्यवाद ${st.slots.name}। आपकी ज़रूरत नोट हो गई है। `, `Shukriya ${st.slots.name}. Aapki requirement note ho gayi hai. `);
    return thanks + followUp();
  }
  function ask(q: Question) { return L(q.en, q.hi || q.en, q.hing || q.en); }

  // ---- booking ----
  function matchResource() { return cfg.resources.find((r) => hasAny(input, [r.name, r.detail, ...r.keywords.split(",")].filter((k) => k.trim()))); }
  function readWhen(bareTime = false) {
    const d = parseDate(input);
    if (d) { if (d !== st.date) st.time = undefined; st.date = d; }
    const t = parseTime(input, cfg.openTime, bareTime);
    if (t) st.time = t; else { const p = parsePart(input); if (p) st.part = p; }
    return !!(d || t);
  }
  async function startBook(): Promise<string> {
    st.flow = "book"; st.misses = 0;
    st.resource ??= (cfg.resources.length === 1 ? cfg.resources[0] : matchResource())?.name;
    if (!cfg.resources.length) { st.flow = "callback"; st.topic = "Wants an appointment"; return contact(); }
    readWhen();
    return nextBook();
  }
  async function nextBook(): Promise<string> {
    if (!st.resource) return say("resource", L("Who or what would you like to book? We have ", "आप किसके लिए बुक करना चाहेंगे? हमारे यहाँ हैं: ", "Aap kiske liye book karna chahenge? Hamare paas hain ")
      + list(cfg.resources.map((r) => `${r.name} (${r.detail})`)) + L(".", "।", "."));
    if (!st.date) return say("when", L("Which day would you like to come?", "आप किस दिन आना चाहेंगे?", "Aap kis din aana chahenge?"));
    const slots = await slotsFor(agentId, cfg, st.resource, st.date);
    if (!slots.length) {
      const wanted = st.date, next = await nextOpenDay(agentId, cfg, st.resource, wanted < today() ? today() : wanted);
      if (!next) { st.flow = "callback"; st.topic = `No slot found for ${st.resource}`; return L("I can't find an open slot, so our team will call you. ", "अभी कोई स्लॉट खाली नहीं है, हमारी टीम आपको कॉल करेगी। ", "Abhi koi slot khaali nahi hai, hamari team aapko call karegi. ") + (await contact()); }
      st.date = next; st.time = undefined;
      return L(`There's nothing available ${day(wanted) === dateLabel(wanted) ? "on " : ""}${day(wanted)}. `, `${day(wanted)} कोई स्लॉट खाली नहीं है। `, `${day(wanted)} koi slot khaali nahi hai. `) + offer(await slotsFor(agentId, cfg, st.resource, next));
    }
    if (!st.time) return offer(slots);
    if (!slots.includes(st.time)) { const near = st.time; st.time = undefined; return L(`${time12(near)} isn't available. `, `${time12(near)} का समय खाली नहीं है। `, `${time12(near)} available nahi hai. `) + offer(slots, near); }
    if (!st.slots.name || !st.slots.phone) return contact();
    return say("confirm", L(`Let me confirm: ${st.resource}, ${day(st.date)} at ${time12(st.time)}, for ${st.slots.name}. Shall I book it?`,
      `मैं दोहरा दूँ: ${st.resource}, ${day(st.date)} ${time12(st.time)}, नाम ${st.slots.name}। क्या बुक कर दूँ?`,
      `Confirm kar lein: ${st.resource}, ${day(st.date)} ${time12(st.time)}, naam ${st.slots.name}. Book kar doon?`));
  }
  function offer(slots: string[], near?: string) {
    st.offered = suggest(slots, near, st.part);
    const on = day(st.date!) === dateLabel(st.date!) ? "on " : "";
    return say("when", L(`For ${st.resource}, ${on}${day(st.date!)}, I have ${list(st.offered.map(time12))}. Which suits you?`,
      `${st.resource} के लिए ${day(st.date!)} ${list(st.offered.map(time12))} खाली है। कौन सा समय ठीक रहेगा?`,
      `${st.resource} ke liye ${day(st.date!)} ${list(st.offered.map(time12))} available hai. Kaunsa time theek rahega?`));
  }
  async function finishBook(): Promise<string> {
    const r = await desk.book({ resource: st.resource!, date: st.date!, time: st.time!, name: st.slots.name, phone: st.slots.phone, replaceId: st.targetId });
    if (!r.ok) { st.time = undefined; return L("Sorry, that slot was just taken. ", "माफ़ कीजिए, वह स्लॉट अभी भर गया। ", "Sorry, woh slot abhi bhar gaya. ") + (await nextBook()); }
    const sent = whatsappReady();
    const text = L(`Done. Your ${cfg.bookingNoun} is confirmed for ${day(st.date!)} at ${time12(st.time!)}.${sent ? " The details are on their way on WhatsApp." : ""} `,
      `हो गया। आपकी बुकिंग ${day(st.date!)} ${time12(st.time!)} के लिए पक्की है।${sent ? " जानकारी व्हाट्सऐप पर भेजी जा रही है।" : ""} `,
      `Ho gaya. Aapki booking ${day(st.date!)} ${time12(st.time!)} ke liye confirm hai.${sent ? " Details WhatsApp par bheji ja rahi hain." : ""} `);
    reset(); st.done = true;
    return text + say("more", more());
  }

  // ---- cancel or reschedule ----
  async function startChange(): Promise<string> { st.flow = "change"; st.mode = hasAny(input, MOVE) ? "move" : "cancel"; return nextChange(); }
  async function nextChange(): Promise<string> {
    if (!st.slots.name || !st.slots.phone) return contact();
    const a = await findBooking(agentId, st.slots.phone, st.slots.name);
    if (!a) {
      st.topic = `Could not find a booking to ${st.mode === "move" ? "reschedule" : "cancel"}`;
      reset();
      return say("callback", L("I couldn't find an upcoming booking with that name and number. Would you like our team to call you?", "इस नाम और नंबर से कोई बुकिंग नहीं मिली। क्या हमारी टीम आपको कॉल करे?", "Is naam aur number se koi booking nahi mili. Kya hamari team aapko call kare?"));
    }
    st.targetId = a.id;
    const [d, t] = a.starts_at.split(" ");
    if (st.mode === "move") {
      st.flow = "book"; st.resource = a.resource; st.date = st.time = undefined;
      return say("when", L(`I found your booking with ${a.resource}, ${day(d)} at ${time12(t)}. What day would you like instead?`, `आपकी बुकिंग मिल गई: ${a.resource}, ${day(d)} ${time12(t)}। अब किस दिन आना चाहेंगे?`, `Aapki booking mil gayi: ${a.resource}, ${day(d)} ${time12(t)}. Ab kis din aana chahenge?`));
    }
    return say("confirmCancel", L(`I found ${a.resource}, ${day(d)} at ${time12(t)}. Shall I cancel it?`, `${a.resource}, ${day(d)} ${time12(t)} की बुकिंग मिली। क्या इसे कैंसिल कर दूँ?`, `${a.resource}, ${day(d)} ${time12(t)} ki booking mili. Cancel kar doon?`));
  }

  /** Answers a side question without losing the caller's place in the flow. */
  async function detour(repeat: () => string | Promise<string>): Promise<string | null> {
    if (!isQuestion(input)) return null;
    const h = (await searchKnowledge(agentId, input))[0];
    return h && h.score >= 0.45 ? (await answer(h)) + " " + (await repeat()) : null;
  }
  async function again(repeat: () => string | Promise<string>) { return L("Sorry, I didn't get that. ", "माफ़ कीजिए, समझ नहीं आया। ", "Sorry, samajh nahi aaya. ") + (await repeat()); }

  async function handlePending(p: string): Promise<string> {
    st.pending = null; // each branch below asks its own next question
    if (p.startsWith("q:")) {
      const q = cfg.questions.find((x) => "q:" + x.key === p);
      if (!q) return nextLead();
      const d = await detour(() => say(p, ask(q))); if (d) return d;
      prefill();
      st.slots[q.key] ??= input.trim().slice(0, 200);
      return nextLead();
    }
    if (p !== "confirm" && p !== "confirmCancel" && hasAny(input, BYE) && !parsePhone(input)) return bye();
    switch (p) {
      case "name": {
        const d = await detour(askName); if (d) return d;
        const n = parseName(input); if (!n) return again(askName);
        st.slots.name = n; return contact();
      }
      case "phone": {
        const n = parsePhone(input);
        if (n) { st.slots.phone = n; return proceed(); }
        return (await detour(askPhone)) ?? again(askPhone);
      }
      case "resource": {
        const r = matchResource() ?? (hasAny(input, ANY) ? cfg.resources[0] : undefined);
        readWhen();
        if (r) { st.resource = r.name; return nextBook(); }
        return (await detour(nextBook)) ?? again(nextBook);
      }
      case "when": {
        const other = matchResource(); if (other && !st.targetId) st.resource = other.name;
        const o = st.offered ?? [];
        const idx = hasAny(input, "first,pehla,pahla,पहला") ? 0 : hasAny(input, "second,doosra,dusra,दूसरा") ? 1 : hasAny(input, "third,last,teesra,तीसरा,आखिरी") ? o.length - 1 : -1;
        if (idx >= 0 && o[idx] && !parseDate(input)) { st.time = o[idx]; return nextBook(); }
        if (readWhen(!!st.offered?.length) || parsePart(input) || other) return nextBook();
        if (o.length === 1 && isYes(input)) { st.time = o[0]; return nextBook(); }
        return (await detour(nextBook)) ?? again(nextBook);
      }
      case "confirm": {
        const before = `${st.date} ${st.time}`;
        if (readWhen() && `${st.date} ${st.time}` !== before) return nextBook();
        if (isNo(input)) { st.time = undefined; st.date = undefined; st.offered = undefined; return say("when", L("No problem. Which day and time would you prefer?", "कोई बात नहीं। आप कौन सा दिन और समय चाहेंगे?", "Koi baat nahi. Kaunsa din aur time chahiye?")); }
        if (isYes(input) || hasAny(input, "book it,book,बुक")) return finishBook();
        return (await detour(nextBook)) ?? again(nextBook);
      }
      case "confirmCancel":
        if (isNo(input) && !change) { reset(); return say("more", L("Okay, I've left it as it is. ", "ठीक है, बुकिंग वैसी ही रहेगी। ", "Theek hai, booking waisi hi rahegi. ") + more()); }
        if (isYes(input) || change) {
          const ok = st.targetId ? await desk.cancel(st.targetId) : false; reset(); st.done = true;
          return say("more", (ok ? L("Your booking is cancelled. ", "आपकी बुकिंग कैंसिल हो गई है। ", "Aapki booking cancel ho gayi hai. ") : L("That booking was already changed. ", "वह बुकिंग पहले ही बदल चुकी है। ", "Woh booking pehle hi badal chuki hai. ")) + more());
        }
        return again(nextChange);
      case "callback":
        if (isYes(input)) { st.flow = "callback"; st.pending = null; return contact(); }
        if (isNo(input)) return say("more", more());
        st.pending = null; return route();
      case "offer":
        if (isNo(input) && !isQuestion(input)) { st.pending = null; return say("more", L("Alright. ", "ठीक है। ", "Theek hai. ") + more()); }
        if (isYes(input) && !isQuestion(input)) return startBook();
        st.pending = null; return route();
      default: // "more"
        st.pending = null;
        if (isNo(input) && words(input).length <= 5) return bye();
        if (isYes(input) && words(input).length <= 2) return L("Sure, please go ahead.", "जी, बताइए।", "Ji, bataiye.");
        return route();
    }
  }
}
