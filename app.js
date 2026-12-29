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
const romanEl = $("roman");
const meaningEl = $("meaning"), tanglishEl = $("tanglish"), repliesEl = $("replies");
const micBtn = $("mic"), speakOtherBtn = $("speakOther"), langLabel = $("langLabel");

let mode = "them";             // "them": other -> Tamil | "me": Tamil -> other
let lastOtherText = "";        // Mode B: latest Hindi/etc text for speak button
let listening = false, recognition = null, clearTimer = null;
let micPausedForSpeech = false;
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

// ---- Indic script -> Roman reading (how to read the heard Hindi etc.) ----
// Kannada/Telugu/Malayalam Unicode blocks parallel Devanagari (ISCII layout),
// so offset-map them to Devanagari first, then one transliterator serves all.
function toDevanagari(text) {
  return [...String(text)].map((ch) => {
    const c = ch.codePointAt(0);
    if (c >= 0x0c00 && c <= 0x0c7f) return String.fromCodePoint(c - 0x300); // Telugu
    if (c >= 0x0c80 && c <= 0x0cff) return String.fromCodePoint(c - 0x380); // Kannada
    if (c >= 0x0d00 && c <= 0x0d7f) return String.fromCodePoint(c - 0x400); // Malayalam
    return ch;
  }).join("");
}
const DV_VOWEL = { "अ":"a","आ":"aa","इ":"i","ई":"ee","उ":"u","ऊ":"oo","ऋ":"ri","ऌ":"li","ए":"e","ऐ":"ai","ओ":"o","औ":"au","ऑ":"o","ऍ":"e","ॐ":"om" };
const DV_CONS = { "क":"k","ख":"kh","ग":"g","घ":"gh","ङ":"ng","च":"ch","छ":"chh","ज":"j","झ":"jh","ञ":"ny","ट":"t","ठ":"th","ड":"d","ढ":"dh","ण":"n","त":"t","थ":"th","द":"d","ध":"dh","न":"n","प":"p","फ":"ph","ब":"b","भ":"bh","म":"m","य":"y","र":"r","ल":"l","व":"v","श":"sh","ष":"sh","स":"s","ह":"h","ळ":"l","ऱ":"r","क़":"q","ख़":"kh","ग़":"gh","ज़":"z","ड़":"d","ढ़":"dh","फ़":"f","य़":"y" };
const DV_SIGN = { "ा":"aa","ि":"i","ी":"ee","ु":"u","ू":"oo","ृ":"ri","ॄ":"ree","े":"e","ै":"ai","ो":"o","ौ":"au","ॉ":"o","ॅ":"e","ॆ":"e","ॊ":"o" };

function indicWordToRoman(word, hindi) {
  const chars = [...word];
  // Syllables: {stem, vowel, inherent, conjunct} ; raw chars pass through.
  const syl = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const two = ch + (chars[i + 1] || "");
    const cons = DV_CONS[two] ? two : (DV_CONS[ch] ? ch : null);
    if (cons) {
      i += cons.length - 1;
      let stem = DV_CONS[cons], vowel = "a", inherent = true, conjunct = false;
      // Consume a virama chain: क्त = k + ta (stem grows, vowel from last cons)
      while (chars[i + 1] === "्" && (DV_CONS[chars[i + 2] + (chars[i + 3] || "")] || DV_CONS[chars[i + 2]])) {
        conjunct = true;
        const n2 = chars[i + 2] + (chars[i + 3] || "");
        const next = DV_CONS[n2] ? n2 : chars[i + 2];
        stem += DV_CONS[next];
        i += 1 + next.length;
        vowel = "a"; inherent = true;
      }
      if (chars[i + 1] === "्") { vowel = ""; inherent = false; i++; }
      else if (DV_SIGN[chars[i + 1]]) { vowel = DV_SIGN[chars[i + 1]]; inherent = false; i++; }
      // Anusvara / chandrabindu after the vowel: में mein, नहीं nahin, इंतज़ार intazaar
      let nasal = "";
      if (chars[i + 1] === "ं" || chars[i + 1] === "ँ") { nasal = "n"; i++; }
      if (chars[i + 1] === "ः") { nasal += "h"; i++; }
      syl.push({ stem, vowel, inherent, conjunct, nasal });
    } else if (DV_VOWEL[ch]) {
      let nasal = "";
      if (chars[i + 1] === "ं" || chars[i + 1] === "ँ") { nasal = "n"; i++; }
      syl.push({ stem: "", vowel: DV_VOWEL[ch], inherent: false, conjunct: false, nasal });
    } else if (ch === "ं" || ch === "ँ") {
      if (syl.length) syl[syl.length - 1].nasal += "n";
    } else if (ch === "ः") {
      if (syl.length) syl[syl.length - 1].nasal += "h";
    } else if (ch !== "्" && ch !== "़") {
      syl.push({ stem: ch, vowel: "", inherent: false, conjunct: false, nasal: "", raw: true });
    }
  }
  // Hindi schwa deletion (readable Hinglish): drop word-final inherent "a"
  // (कल kal, काम kaam), and a medial inherent "a" before a simple syllable
  // with a full vowel (करना karna, सरकार sarkar) — not before a conjunct
  // (नमस्ते namaste). Single-syllable words keep it.
  const real = syl.filter((s) => !s.raw);
  if (!hindi && real.length) { const l=real[real.length-1]; if (l.nasal==="n") l.nasal="m"; }
  if (hindi && real.length) {
    const l = real[real.length - 1];
    if (l.vowel === "aa") l.vowel = "a";          // आना aana, करना karna
    if (l.vowel === "ee") l.vowel = "i";          // की ki, महीने mahine-ish
  }
  if (hindi && real.length > 1) {
    const last = real[real.length - 1];
    if (last.inherent && !last.nasal) last.vowel = "";
    for (let i = 1; i < real.length - 1; i++) {
      const s = real[i], next = real[i + 1];
      if (s.inherent && !s.nasal && !(real[i-1] && real[i-1].nasal) && !next.inherent && next.vowel && !next.conjunct && next.stem) s.vowel = "";
    }
  }
  // Glide before independent vowel: कीजिए kijiye, चाहिए chahiye
  let out = "";
  syl.forEach((s, idx) => {
    if (!s.stem && s.vowel && idx > 0 && /(i|ee)$/.test(out) && /^[aeiou]/.test(s.vowel)) out += "y";
    out += s.stem + s.vowel + (s.nasal || "");
  });
  return out;
}

function indicToRoman(text) {
  if (!text) return "";
  const hindi = /[ऀ-ॿ]/.test(text); // schwa deletion is Hindi-only
  const dev = toDevanagari(text.replace(/[ൻർൽൾൺൿ]/g, (c) => ({ "ൻ":"n","ർ":"r","ൽ":"l","ൾ":"l","ൺ":"n","ൿ":"k" }[c])));
  if (!/[ऀ-ॿ]/.test(dev)) return ""; // English / already Roman: no duplicate line
  const out = dev.split(/(\s+)/).map((part) => (/^\s+$/.test(part) ? part : indicWordToRoman(part, hindi))).join("");
  const clean = out.replace(/\s+/g, " ").trim();
  return clean ? clean[0].toUpperCase() + clean.slice(1) : clean;
}

function speak(text, langCode, pauseMic) {
  if (!text || !("speechSynthesis" in window)) return;
  lastSpoken = text.trim().toLowerCase();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = langCode === "ta" ? "ta-IN" : LANGS[langCode].speech;
  u.rate = 0.95;
  // Mode B auto-speak: pause the Tamil mic while Hindi voice plays so the
  // phone doesn't hear itself and loop. Resume listening when voice ends.
  if (pauseMic && listening && recognition) {
    micPausedForSpeech = true;
    try { recognition.stop(); } catch (e) { /* ignore */ }
    const resume = () => {
      if (!micPausedForSpeech) return;
      micPausedForSpeech = false;
      if (listening) startListening();
    };
    u.onend = resume;
    u.onerror = resume;
    setTimeout(resume, 15000); // safety if onend never fires
  }
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

// Mode A order: heard (original script) -> Roman reading -> Tanglish (big)
// -> Tamil script below.
// Mode B order: Tamil heard -> Tanglish of it -> other-language script (big)
// -> its Roman reading (dark) -> big speak button.
function showLive(heard, meaning, tanglish) {
  heardEl.textContent = heard || "";
  if (mode === "me") {
    romanEl.textContent = tamilToTanglish(heard || "");
    tanglishEl.textContent = meaning || ""; // other-language script, big slot
    meaningEl.textContent = tanglish || ""; // Roman reading, dark in mode-me
  } else {
    romanEl.textContent = indicToRoman(heard || "");
    tanglishEl.textContent = tanglish || "";
    meaningEl.textContent = meaning || "";
  }
  clearTimeout(clearTimer);
  // Live-only: old speech disappears, screen always shows only "now".
  clearTimer = setTimeout(() => {
    heardEl.textContent = ""; romanEl.textContent = "";
    tanglishEl.textContent = mode === "me"
      ? LANGS[langSel.value].name + " inga varum" : "Tanglish meaning inga varum";
    meaningEl.textContent = mode === "me"
      ? "English letters-la padikka inga varum" : "Tamil meaning keezha varum";
    repliesEl.innerHTML = "";
    speakOtherBtn.hidden = true; lastOtherText = "";
    statusEl.textContent = listening
      ? (mode === "me" ? "Kettukitte irukken… Tamil-la pesunga" : "Kettukitte irukken… pakathula pesunga")
      : statusEl.textContent;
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

async function translateRaw(text, from, to) {
  // Free public endpoints, no key. (Rate limits are per-IP, so these work
  // from a user's phone even when a datacenter IP is throttled.)
  let out = "";
  try {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
      from + "&tl=" + to + "&dt=t&q=" + encodeURIComponent(text);
    const res = await fetch(url);
    const data = await res.json();
    out = (data[0] || []).map((seg) => seg[0]).join("");
  } catch (e) { /* try next */ }
  if (!out) {
    const url = "https://api.mymemory.translated.net/get?q=" +
      encodeURIComponent(text) + "&langpair=" + from + "|" + to;
    const res = await fetch(url);
    const data = await res.json();
    const t = data && data.responseData && data.responseData.translatedText;
    if (t && !/MYMEMORY WARNING/i.test(t)) out = t;
  }
  if (!out) throw new Error("fallback empty");
  return out;
}

async function translateFallback(text, langCode) {
  const tamil = await translateRaw(text, langCode, "ta");
  return {
    tamil,
    tanglish: tamilToTanglish(tamil),
    replies: TEMPLATE_REPLIES.map((r) => ({
      tamil: r.ta, tanglish: r.tg, other: CHIPS[r.key][langCode],
      roman: indicToRoman(CHIPS[r.key][langCode]),
    })),
  };
}

async function translateText(text, langCode) {
  if (mode === "me") {
    // Tamil -> selected language. meaning slot = other script,
    // tanglish slot = its Roman reading (English letters).
    const other = await translateRaw(text, "ta", langCode);
    return {
      tamil: other,
      tanglish: langCode === "en" ? "" : indicToRoman(other),
      replies: [],
    };
  }
  let out = null;
  // No server configured (GitHub Pages): go straight to fallback.
  // Calling /api/translate there just 404s and wastes live-translation time.
  if (API_BASE) {
    try { out = await translateViaServer(text, langCode); }
    catch (e) { /* fall through to fallback */ }
  }
  if (!out) out = await translateFallback(text, langCode);
  if (mode === "them" && out && !out.tanglish && out.tamil) out.tanglish = tamilToTanglish(out.tamil);
  if (out && out.replies) out.replies.forEach((r) => { if (!r.roman && r.other) r.roman = indicToRoman(r.other); });
  return out;
}

// Live interim translation: as they speak, Tamil + Tanglish update below.
// No voice for interim (echo/overlap), no replies yet — final does those.
function scheduleInterim(text) {
  const clean = (text || "").trim();
  if (clean.length < 2 || clean === lastInterimText) return;
  if (clean.toLowerCase() === lastSpoken) return; // our own echo
  heardEl.textContent = clean;
  romanEl.textContent = mode === "me" ? tamilToTanglish(clean) : indicToRoman(clean);
  repliesEl.innerHTML = ""; // old replies belong to the previous sentence
  if (mode === "me") speakOtherBtn.hidden = true;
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
    statusEl.textContent = mode === "me"
      ? "Kettukitte irukken… Tamil-la pesunga" : "Kettukitte irukken… pakathula pesunga";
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
  if (!tanglishEl.textContent || tanglishEl.textContent === "Tanglish meaning inga varum" ||
      tanglishEl.textContent === LANGS[langCode].name + " inga varum") {
    showLive(clean, "…", "…");
  } else {
    heardEl.textContent = clean;
    romanEl.textContent = mode === "me" ? tamilToTanglish(clean) : indicToRoman(clean);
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
  if (mode === "me") {
    // Opposite person hears it: auto-speak final in their language
    // (mic paused during voice), big button to repeat anytime.
    lastOtherText = out.tamil;
    speakOtherBtn.textContent = "🔊 " + LANGS[langCode].name + "-la sollu";
    speakOtherBtn.hidden = false;
    repliesEl.innerHTML = "";
    statusEl.textContent = listening ? "Kettukitte irukken… Tamil-la pesunga" : "Ready";
    speak(out.tamil, langCode, true);
  } else {
    showReplies(out.replies, langCode);
    statusEl.textContent = listening ? "Kettukitte irukken… pakathula pesunga" : "Ready";
    speak(out.tamil, "ta"); // Tamil meaning in the ear (AirPods / earbuds)
  }
}

// ---- Continuous ambient listening (anyone speaking nearby) ----
function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    statusEl.textContent = "Indha browser-la mic speech illa. Chrome / Safari-la open pannunga, illa keezha type pannunga.";
    return;
  }
  recognition = new SR();
  recognition.lang = mode === "me" ? "ta-IN" : LANGS[langSel.value].speech;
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
    if (listening && !micPausedForSpeech) { try { recognition.start(); } catch (e) { /* already starting */ } }
  };
  listening = true;
  micBtn.classList.add("on");
  micBtn.textContent = "⏹️ Stop listening";
  statusEl.textContent = mode === "me"
    ? "Kettukitte irukken… Tamil-la pesunga"
    : "Kettukitte irukken… pakathula yaaru pesinaalum varum";
  try { recognition.start(); } catch (e) { /* ignore */ }
  if ("wakeLock" in navigator) navigator.wakeLock.request("screen").catch(() => {});
}

function stopListening() {
  listening = false;
  micPausedForSpeech = false;
  micBtn.classList.remove("on");
  micBtn.textContent = "🎙️ Start listening";
  statusEl.textContent = "Mic niruthiyachu. Start panna marupadiyum kekkum.";
  if (recognition) { try { recognition.stop(); } catch (e) { /* ignore */ } }
}

micBtn.addEventListener("click", () => (listening ? stopListening() : startListening()));
langSel.addEventListener("change", () => {
  if (mode === "me") {
    tanglishEl.textContent = LANGS[langSel.value].name + " inga varum";
    speakOtherBtn.hidden = true; lastOtherText = "";
  }
  if (listening && mode === "them") { stopListening(); startListening(); }
  // Mode B mic stays Tamil; only the output language changed.
});
speakOtherBtn.addEventListener("click", () => speak(lastOtherText, langSel.value, true));

// Direction toggle: "Avanga pesuradhu" (other -> Tamil) |
// "Naan pesuradhu" (Tamil -> other, for the opposite person).
function setMode(next) {
  if (next === mode && document.body.classList.contains("mode-me") === (next === "me")) return;
  mode = next;
  document.body.classList.toggle("mode-me", mode === "me");
  document.querySelectorAll("[data-mode]").forEach((b) =>
    b.classList.toggle("on", b.dataset.mode === mode));
  langLabel.textContent = mode === "me" ? "Opp person language" : "Avanga pesura language";
  translateSeq++; clearTimeout(interimTimer); lastInterimText = ""; lastSpoken = "";
  heardEl.textContent = ""; romanEl.textContent = "";
  tanglishEl.textContent = mode === "me"
    ? LANGS[langSel.value].name + " inga varum" : "Tanglish meaning inga varum";
  meaningEl.textContent = mode === "me"
    ? "English letters-la padikka inga varum" : "Tamil meaning keezha varum";
  repliesEl.innerHTML = "";
  speakOtherBtn.hidden = true; lastOtherText = "";
  micPausedForSpeech = false;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (listening) { stopListening(); startListening(); } // new recognition lang
  else statusEl.textContent = mode === "me"
    ? "Mic start panni Tamil-la pesunga, " + LANGS[langSel.value].name + "-la varum"
    : "Mic start panna, pakathula yaaru pesinaalum kekkum";
}
document.querySelectorAll("[data-mode]").forEach((btn) =>
  btn.addEventListener("click", () => setMode(btn.dataset.mode)));
document.querySelectorAll("[data-chip]").forEach((btn) => {
  btn.addEventListener("click", () => speak(CHIPS[btn.dataset.chip][langSel.value], langSel.value));
});
$("typed").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("typedText").value;
  $("typedText").value = "";
  handleSentence(v);
});

// Dark/prominent choice: Tanglish dark (default) or Tamil dark. Saved per user.
function setDarkChoice(choice) {
  const tamilDark = choice === "tamil";
  document.body.classList.toggle("tamil-dark", tamilDark);
  document.querySelectorAll("[data-dark]").forEach((b) =>
    b.classList.toggle("on", b.dataset.dark === (tamilDark ? "tamil" : "tanglish")));
  try { localStorage.setItem("darkChoice", tamilDark ? "tamil" : "tanglish"); } catch (e) { /* private mode */ }
}
document.querySelectorAll("[data-dark]").forEach((btn) =>
  btn.addEventListener("click", () => setDarkChoice(btn.dataset.dark)));
try { setDarkChoice(localStorage.getItem("darkChoice") || "tanglish"); }
catch (e) { setDarkChoice("tanglish"); }
