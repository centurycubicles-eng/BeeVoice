export type Regional = "ta" | "te" | "bn" | "mr" | "gu" | "kn" | "ml" | "pa";
export type Lang = "en" | "hi" | "hing" | Regional;
export type Industry = "clinic" | "realestate" | "education" | "general";
export type Resource = { name: string; detail: string; keywords: string };
export type Question = { key: string; label: string; en: string; hi: string; hing: string };

export type AgentConfig = {
  agentName: string;
  businessName: string;
  industry: Industry;
  tone: "professional" | "friendly" | "formal";
  voice: "female" | "male";
  hindi: boolean;
  /** Added after the first version, so older saved receptionists may not have these. */
  languages?: Regional[];
  welcomes?: Partial<Record<Regional, string>>;
  mainLang?: Lang; // spoken first on phone calls
  record?: boolean;
  recordDays?: number;
  welcomeEn: string;
  welcomeHi: string;
  instructions: string;
  openDays: number[]; // 0 = Sunday
  openTime: string;
  closeTime: string;
  slotMinutes: number;
  holidays: string[];
  bookingNoun: string;
  resources: Resource[];
  questions: Question[];
  transferKeywords: string;
  emergencyKeywords: string;
  transferNumber: string;
  phoneNumber: string;
};

export type Agent = {
  id: number; name: string; industry: Industry; draft: AgentConfig; published: AgentConfig | null;
  version: number; updated_at: string; brand_id: number;
};
export type Call = {
  id: number; agent_id: number; channel: string; caller_phone: string; caller_name: string; language: Lang;
  status: "live" | "completed" | "transferred"; outcome: string; reason: string; summary: string; sentiment: string;
  started_at: string; ended_at: string | null; duration: number; sample: number; external_id: string | null;
  config: string; state: string;
  provider: string; recording: string; taken_by: number | null; taken_seen: string | null;
};
export type Turn = { id: number; call_id: number; role: "caller" | "agent" | "staff" | "action"; text: string; kind: string; created_at: string };
export type Lead = {
  id: number; agent_id: number; call_id: number | null; name: string; phone: string; requirement: string;
  details: string; score: "hot" | "warm" | "cold"; status: string; created_at: string; sample: number;
};
export type Appointment = {
  id: number; agent_id: number; call_id: number | null; name: string; phone: string; resource: string;
  starts_at: string; status: "booked" | "cancelled" | "completed"; created_at: string; sample: number;
};
export type Message = {
  id: number; agent_id: number; call_id: number | null; to_phone: string; body: string; status: string;
  error: string; created_at: string; sample: number;
};
