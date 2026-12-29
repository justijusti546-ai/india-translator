// India Translator — live-only UI.
// Translation order:
//   1) POST {API_BASE}/api/translate  (Vercel serverless, key stays on server)
//   2) Free MyMemory fallback for the Tamil meaning + template replies.
// NEVER put an API key in this file. Keys live only in Vercel env vars.
// On GitHub Pages set API_BASE to your Vercel deployment URL, e.g.
//   const API_BASE = "https://india-translator.vercel.app";
const API_BASE = "";

const LANGS = {
  ta: { name: "Tamil",     speech: "ta-IN" },
  hi: { name: "Hindi",     speech: "hi-IN" },
  en: { name: "English",   speech: "en-IN" },
  kn: { name: "Kannada",   speech: "kn-IN" },
  te: { name: "Telugu",    speech: "te-IN" },
  ml: { name: "Malayalam", speech: "ml-IN" },
};

// Fast-reply chips: tap -> speaks immediately in the selected language.
const CHIPS = {
  wait:   { ta: "கொஞ்சம் wait பண்ணுங்க", hi: "कृपया थोड़ा इंतज़ार कीजिए", kn: "ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಕಾಯಿರಿ", te: "దయచేసి కొంచెం వేచి ఉండండి", ml: "ദയവായി കുറച്ച് കാത്തിരിക്കൂ", en: "Please wait a moment" },
  repeat: { ta: "மறுபடியும் மெதுவா சொல்லுங்க", hi: "कृपया फिर से धीरे बोलिए", kn: "ದಯವಿಟ್ಟು ಮತ್ತೆ ನಿಧಾನವಾಗಿ ಹೇಳಿ", te: "దయచేసి మళ్లీ నెమ్మదిగా చెప్పండి", ml: "ദയവായി വീണ്ടും പതുക്കെ പറയൂ", en: "Please say that again slowly" },
  ok:     { ta: "சரி, ஓகே", hi: "ठीक है", kn: "ಸರಿ, ಓಕೆ", te: "సరే, ఓకే", ml: "ശരി, ഓക്കേ", en: "Okay, fine" },
  no:     { ta: "வேணாம்", hi: "नहीं, नहीं चाहिए", kn: "ಬೇಡ", te: "వద్దు", ml: "വേണ്ട", en: "No, I don't want it" },
};

// Template replies used only when no AI server is configured.
const TEMPLATE_REPLIES = [
  { ta: "சரி, ஓகே", tg: "Sari, ok", key: "ok" },
  { ta: "கொஞ்சம் wait பண்ணுங்க", tg: "Konjam wait pannunga", key: "wait" },
  { ta: "மறுபடியும் மெதுவா சொல்லுங்க", tg: "Marupadiyum medhuva sollunga", key: "repeat" },
];

const $ = (id) => document.getElementById(id);
const themSel = $("themLang"), mySel = $("myLang"), statusEl = $("status"), heardEl = $("heard");
const romanEl = $("roman");
const meaningEl = $("meaning"), tanglishEl = $("tanglish"), repliesEl = $("replies");
const micBtn = $("mic"), speakOtherBtn = $("speakOther");
const browserNoticeEl = $("browserNotice");

// iPhone Chrome (CriOS) and other iOS browsers use WKWebView, which has no
// webkitSpeechRecognition — mic start silently does nothing there. Detect it
// up front and tell the user plainly instead of letting the mic look broken.
function speechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function unsupportedMicMessage() {
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS || /CriOS/i.test(ua)) {
    return "iPhone Chrome-la mic speech work aagadhu. Indha link-a Safari-la open pannunga, mic work aagum. Android Chrome-la work aagum.";
  }
  return "Indha browser-la mic speech work aagadhu. Chrome / Safari-la open pannunga, mic work aagum. Illa-na keezha type panni translate pannunga.";
}
function showUnsupportedMicNotice() {
  if (speechRecognitionCtor()) return false;
  const msg = unsupportedMicMessage();
  if (browserNoticeEl) { browserNoticeEl.textContent = msg; browserNoticeEl.hidden = false; }
  statusEl.textContent = msg;
  micBtn.textContent = "🎙️ Mic indha browser-la illa";
  return true;
}

let mode = "them";             // "them": avanga pesuradhu | "me": naan pesuradhu
let lastMeaningText = "";      // latest meaning, for the speak button

// Two selectors: Avanga language + En language (default Hindi -> Tamil).
// Direction toggle swaps who speaks: hear speaker, show meaning to listener.
function themLang() { return themSel.value; }
function myLang() { return mySel.value; }
function speakerLang() { return mode === "me" ? myLang() : themLang(); }
function listenerLang() { return mode === "me" ? themLang() : myLang(); }
function sameLang() { return themLang() === myLang(); }
function readingOf(text, lang) {
  if (!text || lang === "en") return "";
  return lang === "ta" ? tamilToTanglish(text) : indicToRoman(text);
}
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
  u.lang = LANGS[langCode].speech;
  u.rate = 0.95;
  // "Naan pesuradhu" auto-speak: pause mic while the other-language voice plays so the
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

// Display order: heard script as-is -> its Roman/Tanglish reading ->
// meaning prominent -> meaning secondary.
// Listener Tamil: Tanglish dark + Tamil light (dark toggle flips emphasis).
// Listener other Indic: script + Roman reading dark. Listener English: English dark.
function placeholderSlots() {
  const l = listenerLang();
  if (l === "ta") return ["Tanglish meaning inga varum", "Tamil meaning keezha varum"];
  if (l === "en") return ["English meaning inga varum", ""];
  return [LANGS[l].name + " inga varum", "English letters-la padikka inga varum"];
}
function showMeaning(meaning) {
  const l = listenerLang();
  if (l === "ta") {
    tanglishEl.textContent = meaning ? tamilToTanglish(meaning) : "";
    meaningEl.textContent = meaning || "";
  } else if (l === "en") {
    tanglishEl.textContent = meaning || "";
    meaningEl.textContent = "";
  } else {
    tanglishEl.textContent = meaning || "";
    meaningEl.textContent = meaning ? indicToRoman(meaning) : "";
  }
}
function clearLive() {
  heardEl.textContent = ""; romanEl.textContent = "";
  const ph = placeholderSlots();
  tanglishEl.textContent = ph[0]; meaningEl.textContent = ph[1];
  repliesEl.innerHTML = "";
  speakOtherBtn.hidden = true; lastMeaningText = "";
}
function showLive(heard, meaning) {
  heardEl.textContent = heard || "";
  romanEl.textContent = readingOf(heard || "", speakerLang());
  showMeaning(meaning);
  clearTimeout(clearTimer);
  // Live-only: old speech disappears, screen always shows only "now".
  clearTimer = setTimeout(() => {
    clearLive();
    statusEl.textContent = listening ? listeningStatus() : statusEl.textContent;
  }, 20000);
}
function listeningStatus() {
  return mode === "me"
    ? "Kettukitte irukken… " + LANGS[myLang()].name + "-la pesunga"
    : "Kettukitte irukken… pakathula pesunga";
}
function updateLangUI() {
  const l = listenerLang();
  document.body.classList.toggle("listener-tamil", l === "ta");
  document.body.classList.toggle("meaning-indic", l !== "ta" && l !== "en");
  speakOtherBtn.textContent = "🔊 " + LANGS[themLang()].name + "-la sollu";
  if (!heardEl.textContent) { const ph = placeholderSlots(); tanglishEl.textContent = ph[0]; meaningEl.textContent = ph[1]; }
  if (sameLang()) statusEl.textContent = "Rendu language-um onne dhaan. Vera vera language choose pannunga.";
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

async function translateFallback(text, speaker) {
  // Listener is Tamil: meaning + template ready replies in Avanga language.
  const tamil = await translateRaw(text, speaker, "ta");
  return {
    meaning: tamil,
    replies: TEMPLATE_REPLIES.map((r) => ({
      tamil: r.ta, tanglish: r.tg, other: CHIPS[r.key][themLang()],
      roman: readingOf(CHIPS[r.key][themLang()], themLang()),
    })),
  };
}

async function translateText(text) {
  const speaker = speakerLang(), listener = listenerLang();
  // AI server path only for the original flow: avanga -> en Tamil, with replies.
  if (API_BASE && mode === "them" && listener === "ta") {
    try {
      const out = await translateViaServer(text, speaker);
      if (out && out.tamil) {
        (out.replies || []).forEach((r) => { if (!r.roman && r.other) r.roman = readingOf(r.other, themLang()); });
        return { meaning: out.tamil, replies: out.replies || [] };
      }
    } catch (e) { /* fall through to fallback */ }
  }
  if (mode === "them" && listener === "ta") return translateFallback(text, speaker);
  const meaning = await translateRaw(text, speaker, listener);
  return { meaning, replies: [] };
}

// Live interim translation: as they speak, meaning updates below.
// No voice for interim (echo/overlap), no replies yet — final does those.
function scheduleInterim(text) {
  const clean = (text || "").trim();
  if (clean.length < 2 || clean === lastInterimText || sameLang()) return;
  if (clean.toLowerCase() === lastSpoken) return; // our own echo
  heardEl.textContent = clean;
  romanEl.textContent = readingOf(clean, speakerLang());
  repliesEl.innerHTML = ""; // old replies belong to the previous sentence
  speakOtherBtn.hidden = true;
  clearTimeout(interimTimer);
  interimTimer = setTimeout(async () => {
    lastInterimText = clean;
    const seq = ++translateSeq;
    let out = null;
    try { out = await translateText(clean); }
    catch (e) { return; } // final result will retry; stay quiet meanwhile
    if (seq !== translateSeq) return; // newer speech already replaced this
    showLive(clean, out.meaning);
    statusEl.textContent = listeningStatus();
  }, 600);
}

async function handleSentence(text) {
  const clean = (text || "").trim();
  if (!clean) return;
  if (sameLang()) { updateLangUI(); return; }
  if (clean.toLowerCase() === lastSpoken) return; // our own echo
  clearTimeout(interimTimer);
  lastInterimText = "";
  const seq = ++translateSeq;
  // Keep the live interim meaning on screen while the final one loads.
  const ph = placeholderSlots();
  if (!tanglishEl.textContent || tanglishEl.textContent === ph[0]) {
    heardEl.textContent = clean;
    romanEl.textContent = readingOf(clean, speakerLang());
    tanglishEl.textContent = "…"; meaningEl.textContent = "…";
  } else {
    heardEl.textContent = clean;
    romanEl.textContent = readingOf(clean, speakerLang());
  }
  statusEl.textContent = "Translate pannitu irukku…";
  let out = null;
  try { out = await translateText(clean); }
  catch (e) { /* handled below */ }
  if (seq !== translateSeq) return; // a newer sentence already replaced this
  if (!out) {
    showLive(clean, "");
    tanglishEl.textContent = "Translate panna mudiyala. Internet check pannunga.";
    meaningEl.textContent = "";
    statusEl.textContent = listening ? listeningStatus() : "Mic start pannunga";
    return;
  }
  showLive(clean, out.meaning);
  lastMeaningText = out.meaning;
  if (mode === "me") {
    // Opposite person hears it in their language (mic paused during voice),
    // big button to repeat anytime.
    speakOtherBtn.hidden = false;
    repliesEl.innerHTML = "";
    statusEl.textContent = listening ? listeningStatus() : "Ready";
    speak(out.meaning, themLang(), true);
  } else {
    if (listenerLang() === "ta") showReplies(out.replies, themLang());
    else repliesEl.innerHTML = "";
    speakOtherBtn.hidden = true;
    statusEl.textContent = listening ? listeningStatus() : "Ready";
    speak(out.meaning, myLang()); // meaning in my ear (AirPods / earbuds)
  }
}

// ---- Continuous ambient listening (anyone speaking nearby) ----
function startListening() {
  if (sameLang()) { updateLangUI(); return; }
  const SR = speechRecognitionCtor();
  if (!SR) { showUnsupportedMicNotice(); return; }
  recognition = new SR();
  recognition.lang = LANGS[speakerLang()].speech;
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
  statusEl.textContent = listeningStatus();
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
function onLangChange(changedIsSpeaker) {
  try {
    localStorage.setItem("themLang", themLang());
    localStorage.setItem("myLang", myLang());
  } catch (e) { /* private mode */ }
  translateSeq++; clearTimeout(interimTimer); lastInterimText = "";
  clearLive();
  updateLangUI();
  if (listening && changedIsSpeaker) { stopListening(); startListening(); }
  else if (!listening && !sameLang()) statusEl.textContent = mode === "me"
    ? "Mic start panni " + LANGS[myLang()].name + "-la pesunga, " + LANGS[themLang()].name + "-la varum"
    : "Mic start panna, pakathula yaaru pesinaalum kekkum";
  showUnsupportedMicNotice(); // keep Safari notice if mic unsupported
}
themSel.addEventListener("change", () => onLangChange(mode === "them"));
mySel.addEventListener("change", () => onLangChange(mode === "me"));
speakOtherBtn.addEventListener("click", () => speak(lastMeaningText, themLang(), true));

// Direction toggle: "Avanga pesuradhu" | "Naan pesuradhu" — swaps speaker.
function setMode(next) {
  mode = next;
  document.querySelectorAll("[data-mode]").forEach((b) =>
    b.classList.toggle("on", b.dataset.mode === mode));
  translateSeq++; clearTimeout(interimTimer); lastInterimText = ""; lastSpoken = "";
  clearLive();
  updateLangUI();
  micPausedForSpeech = false;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (listening) { stopListening(); startListening(); } // new recognition lang
  else if (!sameLang()) statusEl.textContent = mode === "me"
    ? "Mic start panni " + LANGS[myLang()].name + "-la pesunga, " + LANGS[themLang()].name + "-la varum"
    : "Mic start panna, pakathula yaaru pesinaalum kekkum";
  showUnsupportedMicNotice(); // keep Safari notice if mic unsupported
}
document.querySelectorAll("[data-mode]").forEach((btn) =>
  btn.addEventListener("click", () => setMode(btn.dataset.mode)));
// Fast chips always speak in Avanga language.
document.querySelectorAll("[data-chip]").forEach((btn) => {
  btn.addEventListener("click", () => speak(CHIPS[btn.dataset.chip][themLang()], themLang()));
});
$("typed").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("typedText").value;
  $("typedText").value = "";
  handleSentence(v);
});

// Restore saved language pair (default Hindi -> Tamil).
try {
  const t = localStorage.getItem("themLang"), m = localStorage.getItem("myLang");
  if (t && LANGS[t]) themSel.value = t;
  if (m && LANGS[m]) mySel.value = m;
  if (sameLang()) { themSel.value = "hi"; mySel.value = "ta"; }
} catch (e) { /* private mode */ }
updateLangUI();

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

// Proactive on load: unsupported mic (iPhone Chrome) shows the Safari message
// immediately, not only after tapping mic. Typed translation keeps working.
showUnsupportedMicNotice();
