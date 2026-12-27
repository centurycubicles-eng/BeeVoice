import type { AgentConfig, Industry } from "./types";

type Faq = [q: string, a: string, hi: string];
const base = {
  tone: "friendly", voice: "female", hindi: true, openTime: "09:00", closeTime: "18:00", openDays: [1, 2, 3, 4, 5, 6],
  slotMinutes: 30, holidays: [], phoneNumber: "", transferNumber: "", emergencyKeywords: "",
  transferKeywords: "human, real person, representative, manager, talk to someone, speak to someone, complaint, insaan, kisi se baat, इंसान, मैनेजर, किसी से बात, शिकायत",
} satisfies Partial<AgentConfig>;

export const TEMPLATES: Record<Industry, { label: string; blurb: string; config: AgentConfig; faqs: Faq[] }> = {
  clinic: {
    label: "Hospital or clinic", blurb: "Books doctors, answers fee and timing questions, escalates emergencies.",
    config: {
      ...base, agentName: "Asha", businessName: "Aarogya Care Clinic", industry: "clinic", bookingNoun: "appointment",
      welcomeEn: "Hello, thank you for calling Aarogya Care Clinic. I'm Asha, the AI receptionist. This call is transcribed. How can I help you?",
      welcomeHi: "नमस्ते, आरोग्य केयर क्लिनिक में आपका स्वागत है। मैं आशा, एआई रिसेप्शनिस्ट हूँ। यह कॉल लिखित रूप में दर्ज होती है। मैं आपकी क्या मदद करूँ?",
      instructions: "Handle administrative questions only. Never give medical advice, a diagnosis or a medicine dose. Offer a doctor's appointment or a transfer for clinical questions.",
      emergencyKeywords: "emergency, chest pain, heart attack, unconscious, not breathing, cant breathe, heavy bleeding, stroke, suicide, seene mein dard, behosh, saans nahi, इमरजेंसी, आपातकाल, सीने में दर्द, बेहोश, सांस नहीं, हार्ट अटैक, खून बह",
      resources: [
        { name: "Dr. Meera Sethi", detail: "General physician", keywords: "meera, sethi, general, physician, fever, cold, cough, bukhar, khansi, मीरा, सेठी, जनरल, फिजिशियन, बुखार, खांसी" },
        { name: "Dr. Arvind Rao", detail: "Cardiologist", keywords: "arvind, rao, cardiologist, cardiology, heart, dil, अरविंद, राव, कार्डियोलॉजिस्ट, हार्ट, दिल" },
        { name: "Dr. Farah Khan", detail: "Paediatrician", keywords: "farah, khan, child, baby, kids, paediatrician, pediatrician, bachcha, bacche, फराह, खान, बच्चा, बच्चे, बच्चों" },
      ],
      questions: [],
    },
    faqs: [
      ["What are the consultation fees?", "General physician consultation is ₹500. Specialist consultation is ₹900. Follow-up within seven days is free.", "जनरल फिजिशियन की फीस 500 रुपये और विशेषज्ञ की फीस 900 रुपये है। सात दिन के अंदर फॉलो-अप मुफ़्त है।"],
      ["What are the clinic timings and opening hours?", "The clinic is open Monday to Saturday, 9 AM to 6 PM. We are closed on Sunday.", "क्लिनिक सोमवार से शनिवार, सुबह 9 बजे से शाम 6 बजे तक खुला है। रविवार को बंद रहता है।"],
      ["What is the clinic address and location?", "We are at 14 Lake View Road, next to the city library.", "हमारा पता है 14 लेक व्यू रोड, सिटी लाइब्रेरी के पास।"],
      ["Do you accept insurance, cashless or TPA?", "We accept most major insurers for cashless treatment. Please bring your insurance card and a photo ID.", "हम ज़्यादातर बड़ी बीमा कंपनियों का कैशलेस इलाज स्वीकार करते हैं। कृपया बीमा कार्ड और फोटो आईडी साथ लाएँ।"],
      ["Which health checkup packages are available?", "The basic health checkup package is ₹1,999 and the full body package is ₹4,499. Both need 10 hours of fasting.", "बेसिक हेल्थ चेकअप 1,999 रुपये और फुल बॉडी पैकेज 4,499 रुपये का है। दोनों के लिए 10 घंटे खाली पेट रहना ज़रूरी है।"],
      ["When will my lab test report be ready?", "Most lab reports are ready within 24 hours. You can collect them at the front desk with your bill number.", "ज़्यादातर लैब रिपोर्ट 24 घंटे में मिल जाती हैं। बिल नंबर दिखाकर फ्रंट डेस्क से ले सकते हैं।"],
    ],
  },
  realestate: {
    label: "Real estate", blurb: "Qualifies buyers by budget, size and location, then schedules site visits.",
    config: {
      ...base, agentName: "Kabir", businessName: "Northline Homes", industry: "realestate", voice: "male", bookingNoun: "site visit",
      openTime: "10:00", closeTime: "18:00", slotMinutes: 60, openDays: [0, 1, 2, 3, 4, 5, 6],
      welcomeEn: "Hello, thank you for calling Northline Homes. I'm Kabir, the AI assistant. This call is transcribed. Are you looking to buy a home?",
      welcomeHi: "नमस्ते, नॉर्थलाइन होम्स में आपका स्वागत है। मैं कबीर, एआई असिस्टेंट हूँ। यह कॉल लिखित रूप में दर्ज होती है। क्या आप घर देख रहे हैं?",
      instructions: "Find out the caller's size, budget and preferred location, then offer a site visit. Never promise discounts, returns or possession dates that are not in the knowledge base.",
      resources: [
        { name: "Northline Greens", detail: "2 and 3 BHK apartments, Sector 82", keywords: "greens, sector 82, apartment, flat, ग्रीन्स, फ्लैट" },
        { name: "Northline Arcade", detail: "Shops and offices, Ring Road", keywords: "arcade, shop, office, commercial, ring road, dukaan, आर्केड, दुकान, ऑफिस" },
      ],
      questions: [
        { key: "bhk", label: "Size", en: "What size are you looking for: 2 BHK, 3 BHK, or a commercial space?", hi: "आपको कितना बड़ा चाहिए: 2 बीएचके, 3 बीएचके या कमर्शियल?", hing: "Aapko kya size chahiye: 2 BHK, 3 BHK ya commercial?" },
        { key: "budget", label: "Budget", en: "What budget do you have in mind?", hi: "आपका बजट कितना है?", hing: "Aapka budget kitna hai?" },
        { key: "location", label: "Location", en: "Which location do you prefer?", hi: "आपको कौन सी लोकेशन पसंद है?", hing: "Aapko kaunsi location pasand hai?" },
      ],
    },
    faqs: [
      ["What is the price of 2 BHK and 3 BHK flats?", "At Northline Greens, 2 BHK homes start at ₹78 lakh and 3 BHK homes start at ₹1.15 crore, before registration charges.", "नॉर्थलाइन ग्रीन्स में 2 बीएचके 78 लाख रुपये से और 3 बीएचके 1.15 करोड़ रुपये से शुरू हैं। रजिस्ट्रेशन अलग है।"],
      ["When is possession? Is it ready to move?", "Northline Greens possession is planned for December 2027. Northline Arcade is ready to move in.", "नॉर्थलाइन ग्रीन्स का पजेशन दिसंबर 2027 में तय है। नॉर्थलाइन आर्केड अभी तैयार है।"],
      ["What amenities are there?", "Northline Greens has a clubhouse, pool, gym, children's play area and covered parking.", "नॉर्थलाइन ग्रीन्स में क्लब हाउस, पूल, जिम, बच्चों का प्ले एरिया और कवर्ड पार्किंग है।"],
      ["Is a home loan available?", "Our team can introduce you to partner banks for a home loan. Approval and rates are decided by the bank.", "हमारी टीम होम लोन के लिए पार्टनर बैंक से मिलवा सकती है। मंज़ूरी और ब्याज दर बैंक तय करता है।"],
      ["Where is the project located?", "Northline Greens is in Sector 82, and Northline Arcade is on Ring Road.", "नॉर्थलाइन ग्रीन्स सेक्टर 82 में है और नॉर्थलाइन आर्केड रिंग रोड पर है।"],
    ],
  },
  education: {
    label: "Education", blurb: "Handles admission enquiries and books counselling sessions.",
    config: {
      ...base, agentName: "Naina", businessName: "Vidya Institute", industry: "education", bookingNoun: "counselling session", openTime: "10:00", closeTime: "17:00",
      welcomeEn: "Hello, thank you for calling Vidya Institute. I'm Naina, the AI admissions assistant. This call is transcribed. How can I help you?",
      welcomeHi: "नमस्ते, विद्या इंस्टीट्यूट में आपका स्वागत है। मैं नैना, एआई एडमिशन असिस्टेंट हूँ। यह कॉल लिखित रूप में दर्ज होती है। मैं आपकी क्या मदद करूँ?",
      instructions: "Answer admission questions from the knowledge base and offer a counselling session. Never guarantee admission, scholarships or placement.",
      resources: [
        { name: "Undergraduate counselling", detail: "BCA, BBA, B.Com", keywords: "undergraduate, bca, bba, bcom, 12th, graduation, बीसीए, बीबीए, बीकॉम, बारहवीं" },
        { name: "Postgraduate counselling", detail: "MBA, MCA", keywords: "postgraduate, mba, mca, masters, एमबीए, एमसीए" },
      ],
      questions: [
        { key: "course", label: "Course", en: "Which course are you interested in?", hi: "आप किस कोर्स में रुचि रखते हैं?", hing: "Aapko kis course mein interest hai?" },
        { key: "qualification", label: "Qualification", en: "What is your latest qualification?", hi: "आपकी अभी तक की पढ़ाई क्या है?", hing: "Aapki latest qualification kya hai?" },
      ],
    },
    faqs: [
      ["What are the course fees?", "BCA and BBA are ₹85,000 a year. B.Com is ₹60,000 a year. MBA and MCA are ₹1,60,000 a year.", "बीसीए और बीबीए की फीस 85,000 रुपये, बीकॉम की 60,000 रुपये और एमबीए, एमसीए की 1,60,000 रुपये सालाना है।"],
      ["What is the eligibility?", "Undergraduate courses need 50% in Class 12. MBA and MCA need a bachelor's degree with 50%.", "ग्रेजुएशन कोर्स के लिए 12वीं में 50% और एमबीए, एमसीए के लिए ग्रेजुएशन में 50% अंक चाहिए।"],
      ["What is the last date for admission?", "Applications for the next session close on 30 June, or earlier if seats fill up.", "अगले सत्र के आवेदन 30 जून तक खुले हैं, या सीटें भरने तक।"],
      ["Is hostel available?", "Yes, separate hostels are available for ₹72,000 a year including meals.", "हाँ, अलग-अलग हॉस्टल उपलब्ध हैं। खाने सहित फीस 72,000 रुपये सालाना है।"],
      ["Are scholarships available?", "Merit scholarships cover up to 40% of tuition for students scoring above 85%.", "85% से ज़्यादा अंक वाले छात्रों को ट्यूशन फीस में 40% तक मेरिट स्कॉलरशिप मिलती है।"],
    ],
  },
  general: {
    label: "Other business", blurb: "A front desk for salons, service centres, hotels and offices.",
    config: {
      ...base, agentName: "Tara", businessName: "Your business", industry: "general", bookingNoun: "appointment",
      welcomeEn: "Hello, thank you for calling. I'm Tara, the AI receptionist. This call is transcribed. How can I help you?",
      welcomeHi: "नमस्ते, कॉल करने के लिए धन्यवाद। मैं तारा, एआई रिसेप्शनिस्ट हूँ। यह कॉल लिखित रूप में दर्ज होती है। मैं आपकी क्या मदद करूँ?",
      instructions: "Answer only from the knowledge base. Take a message when unsure.",
      resources: [{ name: "Front desk", detail: "General appointment", keywords: "" }],
      questions: [{ key: "requirement", label: "Requirement", en: "What do you need help with?", hi: "आपको किस चीज़ में मदद चाहिए?", hing: "Aapko kis cheez mein help chahiye?" }],
    },
    faqs: [],
  },
};
