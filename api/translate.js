// Vercel serverless function: POST /api/translate { text, sourceLang }
// Keys come ONLY from environment variables (Vercel dashboard):
//   OPENAI_API_KEY  -> full result: Tamil meaning + Tanglish + 3 smart replies
//   SARVAM_API_KEY  -> Tamil meaning via Sarvam translate + template replies
// No key set -> 501, and the frontend falls back to the free endpoint.

const LANG_NAMES = { hi: "Hindi", kn: "Kannada", te: "Telugu", ml: "Malayalam", en: "English" };
const SARVAM_CODES = { hi: "hi-IN", kn: "kn-IN", te: "te-IN", ml: "ml-IN", en: "en-IN" };
const CHIPS = {
  ok:     { hi: "ठीक है", kn: "ಸರಿ, ಓಕೆ", te: "సరే, ఓకే", ml: "ശരി, ഓക്കേ", en: "Okay, fine" },
  wait:   { hi: "कृपया थोड़ा इंतज़ार कीजिए", kn: "ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಕಾಯಿರಿ", te: "దయచేసి కొంచెం వేచి ఉండండి", ml: "ദയവായി കുറച്ച് കാത്തിരിക്കൂ", en: "Please wait a moment" },
  repeat: { hi: "कृपया फिर से धीरे बोलिए", kn: "ದಯವಿಟ್ಟು ಮತ್ತೆ ನಿಧಾನವಾಗಿ ಹೇಳಿ", te: "దయచేసి మళ్లీ నెమ్మదిగా చెప్పండి", ml: "ദയവായി വീണ്ടും പതുക്കെ പറയൂ", en: "Please say that again slowly" },
};

function templateReplies(lang) {
  return [
    { tamil: "சரி, ஓகே", tanglish: "Sari, ok", other: CHIPS.ok[lang], roman: "" },
    { tamil: "கொஞ்சம் wait பண்ணுங்க", tanglish: "Konjam wait pannunga", other: CHIPS.wait[lang], roman: "" },
    { tamil: "மறுபடியும் மெதுவா சொல்லுங்க", tanglish: "Marupadiyum medhuva sollunga", other: CHIPS.repeat[lang], roman: "" },
  ];
}

async function viaOpenAI(text, lang, key) {
  const prompt =
    "A person near the user spoke in " + LANG_NAMES[lang] + ": \"" + text + "\"\n" +
    "Reply with ONLY JSON: {\"tamil\": simple Tamil meaning, " +
    "\"tanglish\": same meaning in Tanglish (Tamil in Roman letters, simple spoken style), " +
    "\"replies\": exactly 3 short ready replies the user can say back, each " +
    "{\"tamil\": what the reply means in Tamil, \"tanglish\": that meaning in Tanglish, " +
    "\"other\": the reply in " + LANG_NAMES[lang] + " script, \"roman\": the reply in Roman letters}}. " +
    "Daily-life context (work, shop, travel, room). Keep everything short and fast to read.";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      temperature: 0.3,
    }),
  });
  if (!res.ok) throw new Error("openai " + res.status);
  const data = await res.json();
  return JSON.parse(data.choices[0].message.content);
}

async function viaSarvam(text, lang, key) {
  const res = await fetch("https://api.sarvam.ai/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({
      input: text,
      source_language_code: SARVAM_CODES[lang],
      target_language_code: "ta-IN",
    }),
  });
  if (!res.ok) throw new Error("sarvam " + res.status);
  const data = await res.json();
  const tamil = data.translated_text || data.output || "";
  if (!tamil) throw new Error("sarvam empty");
  return { tamil, tanglish: "", replies: templateReplies(lang) };
}

module.exports = async (req, res) => {
  // Allow the GitHub Pages frontend to call this Vercel endpoint.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const { text, sourceLang } = req.body || {};
  if (!text || !LANG_NAMES[sourceLang]) {
    return res.status(400).json({ error: "text and sourceLang (hi|kn|te|ml|en) required" });
  }
  try {
    if (process.env.OPENAI_API_KEY) {
      return res.status(200).json(await viaOpenAI(text, sourceLang, process.env.OPENAI_API_KEY));
    }
    if (process.env.SARVAM_API_KEY) {
      return res.status(200).json(await viaSarvam(text, sourceLang, process.env.SARVAM_API_KEY));
    }
    return res.status(501).json({ error: "No API key configured on server" });
  } catch (e) {
    return res.status(502).json({ error: String(e && e.message || e) });
  }
};
