import type { AgentConfig, Lang, Regional } from "./types";

type Pack = {
  name: string; own: string; code: string; script: RegExp;
  welcome: string; askName: string; askPhone: string; again: string; saved: string; bye: string; connect: string; emergency: string; silent: string; recorded: string; noted: string;
  /** Said by callers. Matched as parts of words, because these languages join endings onto words. */
  urgent: string; person: string; done: string; nameIs: RegExp;
};
/** Languages beyond English, Hindi and Hinglish. {a} is the receptionist, {b} the business and {n} the caller. */
export const REGIONAL: Record<Regional, Pack> = {
  ta: { name: "Tamil", own: "தமிழ்", code: "ta-IN", script: /[\u0B80-\u0BFF]/,
    welcome: "வணக்கம், {b}-க்கு அழைத்ததற்கு நன்றி. நான் {a}, AI ரிசெப்ஷனிஸ்ட். இந்த உரையாடல் எழுத்தில் பதிவாகிறது. நான் எப்படி உதவலாம்?",
    askName: "உங்கள் பெயரைச் சொல்லுங்கள்.", askPhone: "உங்கள் 10 இலக்க மொபைல் எண்ணைச் சொல்லுங்கள்.", again: "மன்னிக்கவும், புரியவில்லை.", saved: "நன்றி {n}. எங்கள் குழு உங்களை விரைவில் அழைக்கும்.",
    bye: "அழைத்ததற்கு நன்றி. வணக்கம்!", connect: "சரி, உங்களை எங்கள் குழுவுடன் இணைக்கிறேன்.", emergency: "இது அவசர நிலையாக இருக்கலாம். உடனே 112 ஐ, அல்லது ஆம்புலன்ஸுக்கு 108 ஐ அழையுங்கள்.",
    silent: "உங்கள் குரல் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.", recorded: "இந்த அழைப்பு பதிவு செய்யப்படுகிறது.", noted: "உங்கள் கோரிக்கையைக் குறித்துக்கொண்டேன்.",
    urgent: "அவசரம்,அவசர,மாரடைப்பு,நெஞ்சு வலி,மயக்க,மூச்சு", person: "மனிதர்,மேலாளர்,ஆளுடன் பேச,புகார்", done: "இல்லை,போதும்,நன்றி", nameIs: /^(என் பெயர்|எனது பெயர்|நான்)\s+/u },
  te: { name: "Telugu", own: "తెలుగు", code: "te-IN", script: /[\u0C00-\u0C7F]/,
    welcome: "నమస్కారం, {b}కు కాల్ చేసినందుకు ధన్యవాదాలు. నేను {a}, AI రిసెప్షనిస్ట్. ఈ సంభాషణ వ్రాతపూర్వకంగా నమోదవుతుంది. నేను మీకు ఎలా సహాయపడగలను?",
    askName: "దయచేసి మీ పేరు చెప్పండి.", askPhone: "మీ 10 అంకెల మొబైల్ నంబర్ చెప్పండి.", again: "క్షమించండి, అర్థం కాలేదు.", saved: "ధన్యవాదాలు {n}. మా బృందం త్వరలో మీకు కాల్ చేస్తుంది.",
    bye: "కాల్ చేసినందుకు ధన్యవాదాలు. నమస్కారం!", connect: "సరే, మిమ్మల్ని మా బృందంతో కలుపుతున్నాను.", emergency: "ఇది అత్యవసర పరిస్థితి కావచ్చు. వెంటనే 112కు, లేదా అంబులెన్స్ కోసం 108కు కాల్ చేయండి.",
    silent: "మీ గొంతు వినిపించడం లేదు. దయచేసి మళ్ళీ చెప్పండి.", recorded: "ఈ కాల్ రికార్డ్ చేయబడుతోంది.", noted: "మీ అభ్యర్థనను నమోదు చేసుకున్నాను.",
    urgent: "అత్యవసర,గుండెపోటు,గుండె నొప్పి,ఛాతీ నొప్పి,స్పృహ,ఊపిరి", person: "మనిషితో,మేనేజర్,ఫిర్యాదు", done: "లేదు,వద్దు,చాలు,ధన్యవాదాలు", nameIs: /^(నా పేరు|నేను)\s+/u },
  bn: { name: "Bengali", own: "বাংলা", code: "bn-IN", script: /[\u0980-\u09FF]/,
    welcome: "নমস্কার, {b}-এ ফোন করার জন্য ধন্যবাদ। আমি {a}, এআই রিসেপশনিস্ট। এই কথোপকথন লিখিতভাবে রাখা হয়। আমি কীভাবে সাহায্য করতে পারি?",
    askName: "দয়া করে আপনার নাম বলুন।", askPhone: "আপনার ১০ সংখ্যার মোবাইল নম্বর বলুন।", again: "দুঃখিত, বুঝতে পারিনি।", saved: "ধন্যবাদ {n}। আমাদের টিম শীঘ্রই আপনাকে ফোন করবে।",
    bye: "ফোন করার জন্য ধন্যবাদ। নমস্কার!", connect: "ঠিক আছে, আপনাকে আমাদের টিমের সঙ্গে যুক্ত করছি।", emergency: "এটি জরুরি অবস্থা হতে পারে। এখনই ১১২ নম্বরে, বা অ্যাম্বুলেন্সের জন্য ১০৮ নম্বরে ফোন করুন।",
    silent: "আপনার কথা শোনা যাচ্ছে না। দয়া করে আবার বলুন।", recorded: "এই কলটি রেকর্ড করা হচ্ছে।", noted: "আপনার অনুরোধ লিখে রাখলাম।",
    urgent: "জরুরি,ইমার্জেন্সি,হার্ট অ্যাটাক,বুকে ব্যথা,অজ্ঞান,শ্বাস", person: "মানুষের সঙ্গে,ম্যানেজার,অভিযোগ", done: "না,ধন্যবাদ", nameIs: /^(আমার নাম|আমি)\s+/u },
  mr: { name: "Marathi", own: "मराठी", code: "mr-IN", script: /[\u0900-\u097F]/,
    welcome: "नमस्कार, {b} मध्ये कॉल केल्याबद्दल धन्यवाद. मी {a}, एआय रिसेप्शनिस्ट. हे संभाषण लिखित स्वरूपात नोंदवले जाते. मी आपली काय मदत करू?",
    askName: "कृपया आपले नाव सांगा.", askPhone: "आपला 10 अंकी मोबाइल नंबर सांगा.", again: "माफ करा, समजले नाही.", saved: "धन्यवाद {n}. आमची टीम लवकरच आपल्याला कॉल करेल.",
    bye: "कॉल केल्याबद्दल धन्यवाद. नमस्कार!", connect: "ठीक आहे, आपल्याला आमच्या टीमशी जोडत आहे.", emergency: "ही आपत्कालीन परिस्थिती असू शकते. कृपया लगेच 112 वर, किंवा रुग्णवाहिकेसाठी 108 वर कॉल करा.",
    silent: "आपला आवाज येत नाही. कृपया पुन्हा सांगा.", recorded: "हा कॉल रेकॉर्ड केला जात आहे.", noted: "आपली विनंती नोंदवली आहे.",
    urgent: "आपत्कालीन,इमर्जन्सी,हार्ट अटॅक,छातीत,बेशुद्ध,श्वास", person: "माणसाशी,मॅनेजर,तक्रार", done: "नाही,नको,धन्यवाद", nameIs: /^(माझे नाव|माझं नाव|मी)\s+/u },
  gu: { name: "Gujarati", own: "ગુજરાતી", code: "gu-IN", script: /[\u0A80-\u0AFF]/,
    welcome: "નમસ્તે, {b}માં કૉલ કરવા બદલ આભાર. હું {a}, એઆઈ રિસેપ્શનિસ્ટ છું. આ વાતચીત લેખિતમાં નોંધાય છે. હું તમારી શું મદદ કરું?",
    askName: "કૃપા કરીને તમારું નામ જણાવો.", askPhone: "તમારો 10 અંકનો મોબાઇલ નંબર જણાવો.", again: "માફ કરશો, સમજાયું નહીં.", saved: "આભાર {n}. અમારી ટીમ જલ્દી તમને કૉલ કરશે.",
    bye: "કૉલ કરવા બદલ આભાર. નમસ્તે!", connect: "ઠીક છે, તમને અમારી ટીમ સાથે જોડું છું.", emergency: "આ ઇમરજન્સી હોઈ શકે છે. તરત જ 112 પર, અથવા એમ્બ્યુલન્સ માટે 108 પર કૉલ કરો.",
    silent: "તમારો અવાજ સંભળાતો નથી. કૃપા કરીને ફરીથી કહો.", recorded: "આ કૉલ રેકોર્ડ થઈ રહ્યો છે.", noted: "તમારી વિનંતી નોંધી લીધી છે.",
    urgent: "ઇમરજન્સી,કટોકટી,હાર્ટ એટેક,છાતીમાં,બેભાન,શ્વાસ", person: "માણસ સાથે,મેનેજર,ફરિયાદ", done: "ના,આભાર", nameIs: /^(મારું નામ|મારુ નામ|હું)\s+/u },
  kn: { name: "Kannada", own: "ಕನ್ನಡ", code: "kn-IN", script: /[\u0C80-\u0CFF]/,
    welcome: "ನಮಸ್ಕಾರ, {b}ಗೆ ಕರೆ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಾನು {a}, ಎಐ ರಿಸೆಪ್ಷನಿಸ್ಟ್. ಈ ಸಂಭಾಷಣೆಯನ್ನು ಬರಹದಲ್ಲಿ ದಾಖಲಿಸಲಾಗುತ್ತದೆ. ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?",
    askName: "ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರು ಹೇಳಿ.", askPhone: "ನಿಮ್ಮ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಹೇಳಿ.", again: "ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ.", saved: "ಧನ್ಯವಾದಗಳು {n}. ನಮ್ಮ ತಂಡ ಶೀಘ್ರದಲ್ಲೇ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ.",
    bye: "ಕರೆ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ!", connect: "ಸರಿ, ನಿಮ್ಮನ್ನು ನಮ್ಮ ತಂಡಕ್ಕೆ ಸಂಪರ್ಕಿಸುತ್ತಿದ್ದೇನೆ.", emergency: "ಇದು ತುರ್ತು ಪರಿಸ್ಥಿತಿ ಆಗಿರಬಹುದು. ತಕ್ಷಣ 112ಕ್ಕೆ, ಅಥವಾ ಆಂಬ್ಯುಲೆನ್ಸ್‌ಗಾಗಿ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ.",
    silent: "ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.", recorded: "ಈ ಕರೆಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ.", noted: "ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ಬರೆದುಕೊಂಡಿದ್ದೇನೆ.",
    urgent: "ತುರ್ತು,ಹೃದಯಾಘಾತ,ಎದೆ ನೋವು,ಪ್ರಜ್ಞೆ,ಉಸಿರಾಟ", person: "ಮನುಷ್ಯರೊಂದಿಗೆ,ಮ್ಯಾನೇಜರ್,ದೂರು", done: "ಇಲ್ಲ,ಬೇಡ,ಸಾಕು,ಧನ್ಯವಾದ", nameIs: /^(ನನ್ನ ಹೆಸರು|ನಾನು)\s+/u },
  ml: { name: "Malayalam", own: "മലയാളം", code: "ml-IN", script: /[\u0D00-\u0D7F]/,
    welcome: "നമസ്കാരം, {b}-ലേക്ക് വിളിച്ചതിന് നന്ദി. ഞാൻ {a}, എഐ റിസപ്ഷനിസ്റ്റ്. ഈ സംഭാഷണം എഴുതി രേഖപ്പെടുത്തുന്നു. ഞാൻ എങ്ങനെ സഹായിക്കണം?",
    askName: "ദയവായി നിങ്ങളുടെ പേര് പറയൂ.", askPhone: "നിങ്ങളുടെ 10 അക്ക മൊബൈൽ നമ്പർ പറയൂ.", again: "ക്ഷമിക്കണം, മനസ്സിലായില്ല.", saved: "നന്ദി {n}. ഞങ്ങളുടെ ടീം ഉടൻ നിങ്ങളെ വിളിക്കും.",
    bye: "വിളിച്ചതിന് നന്ദി. നമസ്കാരം!", connect: "ശരി, നിങ്ങളെ ഞങ്ങളുടെ ടീമുമായി ബന്ധിപ്പിക്കുന്നു.", emergency: "ഇത് അടിയന്തര സാഹചര്യമാകാം. ഉടൻ 112-ലേക്കോ ആംബുലൻസിനായി 108-ലേക്കോ വിളിക്കൂ.",
    silent: "നിങ്ങളുടെ ശബ്ദം കേൾക്കുന്നില്ല. ദയവായി വീണ്ടും പറയൂ.", recorded: "ഈ കോൾ റെക്കോർഡ് ചെയ്യുന്നു.", noted: "നിങ്ങളുടെ ആവശ്യം കുറിച്ചെടുത്തു.",
    urgent: "അടിയന്തര,ഹൃദയാഘാതം,നെഞ്ചുവേദന,നെഞ്ച് വേദന,ബോധം,ശ്വാസം", person: "മനുഷ്യനോട്,മാനേജർ,പരാതി", done: "ഇല്ല,വേണ്ട,മതി,നന്ദി", nameIs: /^(എന്റെ പേര്|എൻ്റെ പേര്|ഞാൻ)\s+/u },
  pa: { name: "Punjabi", own: "ਪੰਜਾਬੀ", code: "pa-IN", script: /[\u0A00-\u0A7F]/,
    welcome: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, {b} ਵਿੱਚ ਕਾਲ ਕਰਨ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ {a}, ਏਆਈ ਰਿਸੈਪਸ਼ਨਿਸਟ ਹਾਂ। ਇਹ ਗੱਲਬਾਤ ਲਿਖਤੀ ਰੂਪ ਵਿੱਚ ਦਰਜ ਹੁੰਦੀ ਹੈ। ਮੈਂ ਤੁਹਾਡੀ ਕੀ ਮਦਦ ਕਰਾਂ?",
    askName: "ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਨਾਮ ਦੱਸੋ।", askPhone: "ਆਪਣਾ 10 ਅੰਕਾਂ ਦਾ ਮੋਬਾਈਲ ਨੰਬਰ ਦੱਸੋ।", again: "ਮਾਫ਼ ਕਰਨਾ, ਸਮਝ ਨਹੀਂ ਆਇਆ।", saved: "ਧੰਨਵਾਦ {n}। ਸਾਡੀ ਟੀਮ ਜਲਦੀ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰੇਗੀ।",
    bye: "ਕਾਲ ਕਰਨ ਲਈ ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ!", connect: "ਠੀਕ ਹੈ, ਤੁਹਾਨੂੰ ਸਾਡੀ ਟੀਮ ਨਾਲ ਜੋੜਿਆ ਜਾ ਰਿਹਾ ਹੈ।", emergency: "ਇਹ ਐਮਰਜੈਂਸੀ ਹੋ ਸਕਦੀ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਤੁਰੰਤ 112 'ਤੇ, ਜਾਂ ਐਂਬੂਲੈਂਸ ਲਈ 108 'ਤੇ ਕਾਲ ਕਰੋ।",
    silent: "ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਦੱਸੋ।", recorded: "ਇਹ ਕਾਲ ਰਿਕਾਰਡ ਕੀਤੀ ਜਾ ਰਹੀ ਹੈ।", noted: "ਤੁਹਾਡੀ ਬੇਨਤੀ ਲਿਖ ਲਈ ਗਈ ਹੈ।",
    urgent: "ਐਮਰਜੈਂਸੀ,ਹਾਰਟ ਅਟੈਕ,ਛਾਤੀ ਵਿੱਚ,ਬੇਹੋਸ਼,ਸਾਹ", person: "ਬੰਦੇ ਨਾਲ,ਮੈਨੇਜਰ,ਸ਼ਿਕਾਇਤ", done: "ਨਹੀਂ,ਬੱਸ,ਧੰਨਵਾਦ", nameIs: /^(ਮੇਰਾ ਨਾਮ|ਮੇਰਾ ਨਾਂ|ਮੈਂ)\s+/u },
};
export const REGIONS = Object.keys(REGIONAL) as Regional[];
export const isRegional = (l: Lang): l is Regional => Object.hasOwn(REGIONAL, l);
export const speechCode = (l: Lang) => (l === "en" ? "en-IN" : isRegional(l) ? REGIONAL[l].code : "hi-IN");
export const langName = (l: string) => ({ en: "English", hi: "Hindi", hing: "Hinglish" } as Record<string, string>)[l] ?? REGIONAL[l as Regional]?.name ?? l;

/** Every language this receptionist may answer in. English is always included. */
export const languagesOf = (c: AgentConfig): Lang[] => ["en", ...(c.hindi ? ["hi", "hing"] as const : []), ...(c.languages ?? []).filter((l) => Object.hasOwn(REGIONAL, l))];
export const firstLanguage = (c: AgentConfig): Lang => (c.mainLang && languagesOf(c).includes(c.mainLang) ? c.mainLang : "en");

export function phrase(l: Lang, k: "silent" | "recorded" | "bye" | "noted" | "connect"): string {
  if (isRegional(l)) return REGIONAL[l][k];
  return ({
    silent: ["Sorry, I can't hear you. Could you say that again?", "माफ़ कीजिए, आवाज़ नहीं आई। कृपया दोबारा कहें।"],
    recorded: ["This call is recorded.", "यह कॉल रिकॉर्ड की जा रही है।"],
    bye: ["I can't hear you, so I'll end the call. Goodbye.", "आपकी आवाज़ नहीं आ रही है, इसलिए कॉल समाप्त की जा रही है। नमस्ते।"],
    noted: ["That's done. Is there anything else I can help with?", "हो गया। क्या मैं और कोई मदद कर दूँ?"],
    connect: ["I'm connecting you to our team now.", "आपको अभी हमारी टीम से जोड़ा जा रहा है।"],
  })[k][l === "en" ? 0 : 1];
}
export function welcome(c: AgentConfig, l: Lang) {
  const text = isRegional(l) ? c.welcomes?.[l]?.trim() || REGIONAL[l].welcome.replace("{a}", c.agentName).replace("{b}", c.businessName) : l === "en" ? c.welcomeEn : c.welcomeHi;
  // Callers must be told about recording, so this is added whatever the greeting says.
  return c.record ? `${text} ${phrase(l, "recorded")}` : text;
}
