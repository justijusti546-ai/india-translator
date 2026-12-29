// India Translator — live-only UI.
// Translation order:
//   1) POST {API_BASE}/api/translate  (Vercel serverless, key stays on server)
//   2) Free MyMemory fallback for the Tamil meaning + template replies.
// NEVER put an API key in this file. Keys live only in Vercel env vars.
// On GitHub Pages set API_BASE to your Vercel deployment URL, e.g.
//   const API_BASE = "https://india-translator.vercel.app";
const API_BASE = "";

const LANGS = {
  hi: { name: "Hindi",     speech: "hi-IN" },
  kn: { name: "Kannada",   speech: "kn-IN" },
  te: { name: "Telugu",    speech: "te-IN" },
  ml: { name: "Malayalam", speech: "ml-IN" },
  en: { name: "English",   speech: "en-IN" },
};

// Fast-reply chips: tap -> speaks immediately in the selected language.
const CHIPS = {
  wait:   { hi: "कृपया थोड़ा इंतज़ार कीजिए", kn: "ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಕಾಯಿರಿ", te: "దయచేసి కొంచెం వేచి ఉండండి", ml: "ദയവായി കുറച്ച് കാത്തിരിക്കൂ", en: "Please wait a moment" },
  repeat: { hi: "कृपया फिर से धीरे बोलिए", kn: "ದಯವಿಟ್ಟು ಮತ್ತೆ ನಿಧಾನವಾಗಿ ಹೇಳಿ", te: "దయచేసి మళ్లీ నెమ్మదిగా చెప్పండి", ml: "ദയവായി വീണ്ടും പതുക്കെ പറയൂ", en: "Please say that again slowly" },
  ok:     { hi: "ठीक है", kn: "ಸರಿ, ಓಕೆ", te: "సరే, ఓకే", ml: "ശരി, ഓക്കേ", en: "Okay, fine" },
  no:     { hi: "नहीं, नहीं चाहिए", kn: "ಬೇಡ", te: "వద్దు", ml: "വേണ്ട", en: "No, I don't want it" },
};

// Template replies used only when no AI server is configured.
const TEMPLATE_REPLIES = [
  { ta: "சரி, ஓகே", tg: "Sari, ok", key: "ok" },
  { ta: "கொஞ்சம் wait பண்ணுங்க", tg: "Konjam wait pannunga", key: "wait" },
  { ta: "மறுபடியும் மெதுவா சொல்லுங்க", tg: "Marupadiyum medhuva sollunga", key: "repeat" },
];

const $ = (id) => document.getElementById(id);
const langSel = $("lang"), statusEl = $("status"), heardEl = $("heard");
const meaningEl = $("meaning"), tanglishEl = $("tanglish"), repliesEl = $("replies");
const micBtn = $("mic");

let listening = false, recognition = null, clearTimer = null;
let lastSpoken = "";           // echo filter: ignore our own voice coming back
let translateSeq = 0;          // only the newest sentence wins (live-only)
let interimTimer = null;       // debounce for live interim translation
let lastInterimText = "";      // don't re-translate the same interim text

// ---- Tamil script -> Tanglish (phonetic, for the line under the meaning) ----
const TA_VOWELS = { "அ":"a","ஆ":"aa","இ":"i","ஈ":"ee","உ":"u","ஊ":"oo","எ":"e","ஏ":"ae","ஐ":"ai","ஒ":"o","ஓ":"o","ஔ":"au","ஃ":"akh" };
const TA_STEM = { "க":"k","ங":"ng","ச":"s","ஞ":"gn","ட":"d","ண":"n","த":"th","ந":"n","ப":"p","ம":"m","ய":"y","ர":"r","ல":"l","வ":"v","ழ":"zh","ள":"l","ற":"r","ன":"n","ஜ":"j","ஷ":"sh","ஸ":"s","ஹ":"h" };
const TA_SIGN = { "ா":"aa","ி":"i","ீ":"ee","ு":"u","ூ":"oo","ெ":"e","ே":"ae","ை":"ai","ொ":"o","ோ":"o","ௌ":"au" };
const TA_GEMINATE = { "க":"kk","ச":"cch","ட":"tt","த":"tth","ப":"pp","ற":"tr","ங":"ngg","ண":"nn","ந":"nn","ம":"mm","ய":"yy","ர":"rr","ல":"ll","வ":"vv","ள":"ll","ன":"nn","ஜ":"jj" };
const TA_NASAL = "ஙஞணநமன";
const TA_VOICED = { "க":"g","ச":"j","ட":"d","த":"dh","ப":"b","ற":"dr" }; // after a nasal

function tamilToTanglish(text) {
  if (!text) return "";
  // Tokenize into syllables: {type:"cons", c, vowel} / {type:"vowel", v} / {type:"raw", v}
  const chars = [...String(text)];
  const toks = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (TA_STEM[ch]) {
      const next = chars[i + 1];
      if (next === "்") { toks.push({ type: "cons", c: ch, vowel: "" }); i++; }
      else if (TA_SIGN[next]) { toks.push({ type: "cons", c: ch, vowel: TA_SIGN[next] }); i++; }
      else toks.push({ type: "cons", c: ch, vowel: "a" });
    } else if (TA_VOWELS[ch]) toks.push({ type: "vowel", v: TA_VOWELS[ch] });
    else toks.push({ type: "raw", v: ch });
  }
  let out = "", prev = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === "raw") { out += t.v; if (/\s/.test(t.v)) prev = null; continue; }
    if (t.type === "vowel") { out += t.v; prev = t; continue; }
    const next = toks[i + 1];
    // Nasal before its pair: அங்கு angu, கொஞ்சம் konjam (not anggu/kognjam).
    if (t.vowel === "" && (t.c === "ங" || t.c === "ஞ") && next && next.type === "cons" && TA_VOICED[next.c]) {
      out += "n"; prev = t; continue;
    }
    // Geminate: க்க, ச்ச, ட்ட, த்த, ப்ப, ற்ற ... render as one doubled stem.
    if (t.vowel === "" && next && next.type === "cons" && next.c === t.c && TA_GEMINATE[t.c]) {
      out += TA_GEMINATE[t.c] + next.vowel;
      prev = next; i++; continue;
    }
    let stem = TA_STEM[t.c];
    if (prev && prev.type === "cons" && prev.vowel === "" && TA_NASAL.includes(prev.c) && TA_VOICED[t.c]) {
      stem = TA_VOICED[t.c];                       // அங்கு angu, இந்த indha, அம்பு ambu
    } else if (t.c === "ட" && prev && prev.type === "cons" && prev.vowel === "") {
      stem = "t";                                  // ஸ்டேஷன் station
    } else if (prev && prev.type !== "raw" && !(prev.type === "cons" && prev.vowel === "")) {
      if (t.c === "க") stem = "g";                 // போகிறான் pogiraan
      else if (t.c === "த") stem = "dh";           // அது adhu
      else if (t.c === "ப") stem = "b";            // ரூபாய் roobaai
    }
    out += stem + t.vowel;
    prev = t;
  }
  out = out.replace(/\s+/g, " ").trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

function speak(text, langCode) {
  if (!text || !("speechSynthesis" in window)) return;
  lastSpoken = text.trim().toLowerCase();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = langCode === "ta" ? "ta-IN" : LANGS[langCode].speech;
  u.rate = 0.95;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function showLive(heard, meaning, tanglish) {
  heardEl.textContent = heard || "";
  meaningEl.textContent = meaning || "";
  tanglishEl.textContent = tanglish || "";
  clearTimeout(clearTimer);
  // Live-only: old speech disappears, screen always shows only "now".
  clearTimer = setTimeout(() => {
    heardEl.textContent = ""; tanglishEl.textContent = "";
    meaningEl.textContent = "Tamil meaning inga varum";
    repliesEl.innerHTML = "";
    statusEl.textContent = listening ? "Kettukitte irukken… pakathula pesunga" : statusEl.textContent;
  }, 20000);
}

function showReplies(replies, langCode) {
  repliesEl.innerHTML = "";
  (replies || []).slice(0, 3).forEach((r) => {
    const b = document.createElement("button");
    b.className = "reply";
    b.innerHTML =
      '<div class="ta"></div><div class="tg"></div>' +
      '<div class="other"></div><div class="roman"></div>' +
      '<div class="speak">🔊 ' + LANGS[langCode].name + '-la sollu (tap)</div>';
    b.querySelector(".ta").textContent = r.tamil || "";
    b.querySelector(".tg").textContent = r.tanglish || "";
    b.querySelector(".other").textContent = r.other || "";
    b.querySelector(".roman").textContent = r.roman || "";
    b.addEventListener("click", () => speak(r.other, langCode));
    repliesEl.appendChild(b);
  });
}

async function translateViaServer(text, langCode) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(API_BASE + "/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, sourceLang: langCode }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error("api " + res.status);
    return await res.json(); // { tamil, tanglish, replies:[{tamil,tanglish,other,roman}] }
  } finally { clearTimeout(t); }
}

async function translateFallback(text, langCode) {
  // Free public endpoints, no key. Meaning only — replies are templates.
  // (Rate limits are per-IP, so these work from a user's phone even when a
  // datacenter IP is throttled.)
  let tamil = "";
  try {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
      langCode + "&tl=ta&dt=t&q=" + encodeURIComponent(text);
    const res = await fetch(url);
    const data = await res.json();
    tamil = (data[0] || []).map((seg) => seg[0]).join("");
  } catch (e) { /* try next */ }
  if (!tamil) {
    const url = "https://api.mymemory.translated.net/get?q=" +
      encodeURIComponent(text) + "&langpair=" + langCode + "|ta";
    const res = await fetch(url);
    const data = await res.json();
    const t = data && data.responseData && data.responseData.translatedText;
    if (t && !/MYMEMORY WARNING/i.test(t)) tamil = t;
  }
  if (!tamil) throw new Error("fallback empty");
  return {
    tamil,
    tanglish: tamilToTanglish(tamil),
    replies: TEMPLATE_REPLIES.map((r) => ({
      tamil: r.ta, tanglish: r.tg, other: CHIPS[r.key][langCode], roman: "",
    })),
  };
}

async function translateText(text, langCode) {
  let out = null;
  // No server configured (GitHub Pages): go straight to fallback.
  // Calling /api/translate there just 404s and wastes live-translation time.
  if (API_BASE) {
    try { out = await translateViaServer(text, langCode); }
    catch (e) { /* fall through to fallback */ }
  }
  if (!out) out = await translateFallback(text, langCode);
  if (out && !out.tanglish && out.tamil) out.tanglish = tamilToTanglish(out.tamil);
  return out;
}

// Live interim translation: as they speak, Tamil + Tanglish update below.
// No voice for interim (echo/overlap), no replies yet — final does those.
function scheduleInterim(text) {
  const clean = (text || "").trim();
  if (clean.length < 2 || clean === lastInterimText) return;
  if (clean.toLowerCase() === lastSpoken) return; // our own echo
  heardEl.textContent = clean;
  repliesEl.innerHTML = ""; // old replies belong to the previous sentence
  clearTimeout(interimTimer);
  interimTimer = setTimeout(async () => {
    lastInterimText = clean;
    const seq = ++translateSeq;
    const langCode = langSel.value;
    let out = null;
    try { out = await translateText(clean, langCode); }
    catch (e) { return; } // final result will retry; stay quiet meanwhile
    if (seq !== translateSeq) return; // newer speech already replaced this
    showLive(clean, out.tamil, out.tanglish);
    statusEl.textContent = "Kettukitte irukken… pakathula pesunga";
  }, 600);
}

async function handleSentence(text) {
  const clean = (text || "").trim();
  if (!clean) return;
  if (clean.toLowerCase() === lastSpoken) return; // our own echo
  clearTimeout(interimTimer);
  lastInterimText = "";
  const seq = ++translateSeq;
  const langCode = langSel.value;
  // Keep the live interim meaning on screen while the final one loads.
  if (!meaningEl.textContent || meaningEl.textContent === "Tamil meaning inga varum") {
    showLive(clean, "…", "");
  } else {
    heardEl.textContent = clean;
  }
  statusEl.textContent = "Translate pannitu irukku…";
  let out = null;
  try { out = await translateText(clean, langCode); }
  catch (e) { /* handled below */ }
  if (seq !== translateSeq) return; // a newer sentence already replaced this
  if (!out) {
    showLive(clean, "Translate panna mudiyala. Internet check pannunga.", "");
    statusEl.textContent = listening ? "Kettukitte irukken…" : "Mic start pannunga";
    return;
  }
  showLive(clean, out.tamil, out.tanglish);
  showReplies(out.replies, langCode);
  statusEl.textContent = listening ? "Kettukitte irukken… pakathula pesunga" : "Ready";
  speak(out.tamil, "ta"); // Tamil meaning in the ear (AirPods / earbuds)
}

// ---- Continuous ambient listening (anyone speaking nearby) ----
function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    statusEl.textContent = "Indha browser-la mic speech illa. Chrome / Safari-la open pannunga, illa keezha type pannunga.";
    return;
  }
  recognition = new SR();
  recognition.lang = LANGS[langSel.value].speech;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (ev) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) handleSentence(r[0].transcript);
      else interim += r[0].transcript;
    }
    if (interim) scheduleInterim(interim); // live Tamil + Tanglish as they speak
  };
  recognition.onerror = (ev) => {
    if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
      listening = false; micBtn.classList.remove("on");
      micBtn.textContent = "🎙️ Start listening";
      statusEl.textContent = "Mic permission venaam-nu solliyachu. Browser settings-la mic allow pannunga.";
    }
    // other errors (no-speech, network): onend restarts us
  };
  recognition.onend = () => {
    if (listening) { try { recognition.start(); } catch (e) { /* already starting */ } }
  };
  listening = true;
  micBtn.classList.add("on");
  micBtn.textContent = "⏹️ Stop listening";
  statusEl.textContent = "Kettukitte irukken… pakathula yaaru pesinaalum varum";
  try { recognition.start(); } catch (e) { /* ignore */ }
  if ("wakeLock" in navigator) navigator.wakeLock.request("screen").catch(() => {});
}

function stopListening() {
  listening = false;
  micBtn.classList.remove("on");
  micBtn.textContent = "🎙️ Start listening";
  statusEl.textContent = "Mic niruthiyachu. Start panna marupadiyum kekkum.";
  if (recognition) { try { recognition.stop(); } catch (e) { /* ignore */ } }
}

micBtn.addEventListener("click", () => (listening ? stopListening() : startListening()));
langSel.addEventListener("change", () => {
  if (listening) { stopListening(); startListening(); } // keep listening, new language
});
document.querySelectorAll("[data-chip]").forEach((btn) => {
  btn.addEventListener("click", () => speak(CHIPS[btn.dataset.chip][langSel.value], langSel.value));
});
$("typed").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("typedText").value;
  $("typedText").value = "";
  handleSentence(v);
});
