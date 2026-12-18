(() => {
  const STORE_KEY = "fitness-log-v1";     // haftalık off günü seçimleri ("w:<pazartesi>")
  const PROG_KEY = "fitness-program-v1";  // { text, imgs, savedAt }: GitHub'daki programın bu cihazdaki kopyası
  const TOKEN_KEY = "fitness-gh-write";   // GitHub anahtarı (sadece programı kaydetmek için)
  const RAW = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/";
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lc = (s) => String(s).toLocaleLowerCase("tr-TR");

  // ---------- Storage ----------
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  let log = readJSON(STORE_KEY) || {};
  const save = () => { localStorage.setItem(STORE_KEY, JSON.stringify(log)); shareSetting("log"); };
  // Her Gemini kutusu için mod: "api" (sitede, API anahtarıyla) ya da "gem" (Gemini uygulamasında, Pro hesapla)
  const MODE_KEY = "fitness-modes";
  let modes = readJSON(MODE_KEY) || {};
  const modeOf = (k) => modes[k] || (localStorage.getItem("fitness-gemini-key") ? "api" : "gem");
  const modeToggleHTML = (k) => `<div class="mode-toggle" role="group" aria-label="Nasıl çalışsın">
      <button data-mode-for="${k}" data-mode="api" class="${modeOf(k) === "api" ? "active" : ""}">Sitede (API)</button>
      <button data-mode-for="${k}" data-mode="gem" class="${modeOf(k) === "gem" ? "active" : ""}">Gem ile (Pro)</button>
    </div>`;
  let stored = readJSON(PROG_KEY) || { text: DEFAULT_PROGRAM, imgs: {}, targets: {} };

  // ---------- Şablon okuma ----------
  function parseDays(str) {
    const out = [];
    for (let t of str.split(/[,&\/+]|\s+ve\s+|\s+-\s+/)) {
      t = lc(t.trim()).replace(/\.$/, "");
      if (!t) continue;
      let i = DAY_NAMES.findIndex((d) => lc(d) === t);
      if (i < 0) i = DAY_SHORT.findIndex((d) => lc(d) === t);
      if (i < 0) i = { pts: 0, cts: 5, cumartesi: 5 }[t] ?? -1;
      if (i < 0 && t.length >= 3) {
        const m = DAY_NAMES.map((d, k) => (lc(d).startsWith(t) ? k : -1)).filter((k) => k >= 0);
        if (m.length === 1) i = m[0];
      }
      out.push(i < 0 ? t : i);
    }
    return out;
  }
  function parseProgram(text) {
    const errors = [];
    const routine = { morning: "", evening: "", after: "" };
    const week = Array(7).fill(null);
    let offs = [];
    let cur = null;
    text.split(/\r?\n/).forEach((raw, n) => {
      const line = raw.trim();
      const ln = n + 1;
      if (!line || line.startsWith("//")) return;
      let m = line.match(/^(sabah|akşam|aksam|sonra|off)\s*:\s*(.*)$/i);
      if (m) {
        const k = lc(m[1]);
        if (k === "off") {
          const ds = parseDays(m[2]);
          ds.filter((d) => typeof d !== "number").forEach((d) => errors.push(`${ln}. satır: "${d}" gün adı anlaşılamadı`));
          offs = ds.filter((d) => typeof d === "number");
        } else routine[k === "sabah" ? "morning" : k === "sonra" ? "after" : "evening"] = m[2].trim();
        return;
      }
      if (line.startsWith("#")) {
        const body = line.replace(/^#+\s*/, "");
        const c = body.indexOf(":");
        if (c < 0) { errors.push(`${ln}. satır: gün satırı "# Pazartesi, Perşembe: Başlık" şeklinde olmalı`); cur = null; return; }
        const title = body.slice(c + 1).trim() || "Antrenman";
        cur = { title, tag: title.split(/\s+/)[0], exercises: [] };
        for (const d of parseDays(body.slice(0, c))) {
          if (typeof d !== "number") errors.push(`${ln}. satır: "${d}" gün adı anlaşılamadı`);
          else if (week[d]) errors.push(`${ln}. satır: ${DAY_NAMES[d]} iki kere yazılmış`);
          else week[d] = cur;
        }
        return;
      }
      if (!cur) { errors.push(`${ln}. satır: hareketten önce "# Gün: Başlık" satırı olmalı`); return; }
      const p = line.replace(/^[-•*]\s*/, "").split("|").map((x) => x.trim());
      if (p.length < 3 || !p[0] || !p[1]) { errors.push(`${ln}. satır: "Türkçe ad | İngilizce ad | 4x10–12 | açıklama" şeklinde olmalı`); return; }
      const sr = p[2].replace(/\s*tekrar\b/gi, "").match(/^(\d+)\s*(?:sets?)?\s*[x×*]\s*(.+)$/i);
      if (!sr) { errors.push(`${ln}. satır: set/tekrar "4x10–12" şeklinde olmalı (yazılan: "${p[2]}")`); return; }
      cur.exercises.push({ tr: p[0], en: p[1], sets: +sr[1], reps: sr[2].trim().replace(/(\d)\s*-\s*(\d)/g, "$1–$2"), desc: p.slice(3).join(" | ") });
    });
    offs.forEach((d) => { if (week[d]) errors.push(`${DAY_NAMES[d]} hem OFF hem antrenman günü olarak yazılmış`); });
    if (!week.some(Boolean)) errors.push("Hiç antrenman günü yok");
    week.forEach((w) => { if (w && !w.exercises.length) errors.push(`"${w.title}" gününde hiç hareket yok`); });
    return { routine, week, errors };
  }

  // ---------- Görsel eşleştirme ----------
  const SYN = { db: "dumbbell", bb: "barbell", woodchopper: "wood chop", woodchop: "wood chop", flye: "fly", flyes: "fly", flys: "fly", pulldown: "pulldown", "pull-down": "pulldown", ez: "ez", "z-bar": "ez bar" };
  const STOP = new Set(["the", "with", "a", "of", "to", "and", "on", "in"]);
  function tokens(s) {
    return lc(s).replace(/[()]/g, " ").split(/[^a-z0-9-]+|-/).flatMap((w) => (SYN[w] || w).split(" "))
      .filter((w) => w && !STOP.has(w)).map((w) => (/(ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  }
  const compact = (s) => tokens(s).join("").replace(/s$/, "");
  const INDEX = EX_INDEX.map(([id, name]) => ({ id, name, t: new Set(tokens(name)), c: compact(name) }));
  function search(q, n = 12) {
    const parts = q.split("/").map((x) => x.trim()).filter(Boolean);
    const score = new Map();
    for (const part of parts) {
      const qt = new Set(tokens(part));
      const qc = compact(part);
      if (!qt.size) continue;
      for (const e of INDEX) {
        let hit = 0;
        qt.forEach((w) => { if (e.t.has(w)) hit++; });
        const same = e.c === qc; // "Push-Up" = "Pushups"
        if (!hit && !same) continue;
        const s = (same ? 2 : 0) + hit / (qt.size + e.t.size - hit) + (hit === qt.size ? 0.5 : 0) + (LOCAL_IMGS.has(e.id) ? 0.05 : 0);
        if (s > (score.get(e) || 0)) score.set(e, s);
      }
    }
    return [...score].sort((a, b) => b[1] - a[1]).slice(0, n).map(([e]) => e);
  }
  function imgFor(en, overrides = stored.imgs) {
    const k = lc(en.trim());
    if (overrides[k]) return overrides[k];
    if (IMG_MAP[k]) return IMG_MAP[k];
    for (const part of k.split("/")) if (IMG_MAP[part.trim()]) return IMG_MAP[part.trim()];
    return search(en, 1)[0]?.id || null;
  }
  // Hedef bölge: TARGETS'ta yoksa İngilizce addaki kelimeden tahmin
  const GUESS = [
    [/pushdown|tricep|dip|skull|kickback|(?<!leg )extension/, { m: "Arka kol (triceps)", f: "Kolunun arkasında, dirsekle omuz arası." }],
    [/curl/, { m: "Ön kol (pazı / biceps)", f: "Kolunun önünde, pazıda." }],
    [/lateral|shoulder|military|arnold|deltoid/, { m: "Omuz", f: "Omuzlarında." }],
    [/rear|face pull|reverse fly|reverse pec/, { m: "Arka omuz · sırtın üstü", f: "Omzun arkasında." }],
    [/shrug/, { m: "Trapez", f: "Boyunla omuz arasında." }],
    [/row|pulldown|pull-up|chin/, { m: "Sırt", f: "Sırtının yanlarında ve ortasında." }],
    [/chest|bench|fly|crossover|push-?up|pec/, { m: "Göğüs", f: "Göğsünde." }],
    [/crunch|plank|ab |abs|sit-up|leg raise|knee raise/, { m: "Karın", f: "Karnının ön tarafında." }],
    [/squat|leg press|lunge|leg extension/, { m: "Bacak (ön)", f: "Uyluğun ön tarafında." }],
    [/leg curl|deadlift|hip thrust|glute|bridge/, { m: "Arka bacak · kalça", f: "Uyluğun arkası ve kalçada." }],
  ];
  function targetFor(en) {
    const k = lc(en.trim());
    const own = stored.targets || {};
    if (own[k]) return own[k];
    if (TARGETS[k]) return TARGETS[k];
    const parts = k.split("/").map((x) => x.trim());
    for (const part of parts) if (own[part] || TARGETS[part]) return own[part] || TARGETS[part];
    for (const [re, t] of GUESS) if (re.test(k)) return t;
    return null;
  }
  const imgSrc = (id, f) => (LOCAL_IMGS.has(id) ? `img/${id}/${f}.jpg` : RAW + encodeURIComponent(id) + `/${f}.jpg`);

  let PROGRAM = parseProgram(stored.text);
  if (PROGRAM.errors.length) { stored = { text: DEFAULT_PROGRAM, imgs: {}, targets: {} }; PROGRAM = parseProgram(DEFAULT_PROGRAM); }

  // ---------- GitHub: program.json ----------
  const API = `https://api.github.com/repos/${REPO}/contents/${PROGRAM_FILE}`;
  const token = () => localStorage.getItem(TOKEN_KEY);
  const b64 = (str) => { const b = new TextEncoder().encode(str); let s = ""; b.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
  function useProgram(p) {
    const res = parseProgram(p.text || "");
    if (res.errors.length) return false;
    const editUntouched = !$("#progText") || $("#progText").value === stored.text;
    stored = { text: p.text, imgs: p.imgs || {}, targets: p.targets || {}, savedAt: p.savedAt || 0 };
    PROGRAM = res;
    localStorage.setItem(PROG_KEY, JSON.stringify(stored));
    if (editUntouched) { draftImgs = { ...stored.imgs }; draftTargets = { ...stored.targets }; if ($("#progText")) $("#progText").value = stored.text; }
    return true;
  }
  async function loadRemote() {
    let p = null;
    try { // API: anında güncel (GitHub Pages ~1 dk gecikmeli)
      const r = await fetch(API + "?ref=main", { cache: "no-store", headers: { Accept: "application/vnd.github.raw+json" } });
      if (r.ok) p = await r.json();
    } catch {}
    if (!p) try { const r = await fetch(PROGRAM_FILE + "?t=" + Date.now(), { cache: "no-store" }); if (r.ok) p = await r.json(); } catch {}
    if (!p || (p.savedAt || 0) < (stored.savedAt || 0)) return;
    if (p.text === stored.text && JSON.stringify(p.imgs || {}) === JSON.stringify(stored.imgs) && JSON.stringify(p.targets || {}) === JSON.stringify(stored.targets || {})) return;
    if (useProgram(p)) renderAll();
  }
  async function gh(url, opts = {}) {
    const r = await fetch(url, { ...opts, cache: "no-store", headers: { Authorization: "Bearer " + token(), Accept: "application/vnd.github+json", ...(opts.body ? { "Content-Type": "application/json" } : {}) } });
    if (r.status === 401) throw new Error("Anahtar geçersiz ya da süresi dolmuş");
    if (r.status === 403 || r.status === 404) throw new Error("Anahtarın bu depoya yazma izni yok");
    if (!r.ok && r.status !== 409 && r.status !== 422) throw new Error("GitHub hatası " + r.status);
    return r;
  }
  async function pushProgram(p) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const cur = await gh(API + "?ref=main");
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const r = await gh(API, { method: "PUT", body: JSON.stringify({ message: "Program güncellendi", content: b64(JSON.stringify(p, null, 2) + "\n"), sha, branch: "main" }) });
      if (r.ok) return;
    }
    throw new Error("GitHub kaydı çakıştı, tekrar dene");
  }

  // ---------- Dates ----------
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = new Date();
  const todayIdx = (today.getDay() + 6) % 7; // Pazartesi = 0
  const monday = new Date(today); monday.setDate(today.getDate() - todayIdx);
  let weekOffset = 0;
  function dateFor(idx) {
    const d = new Date(monday); d.setDate(monday.getDate() + idx + weekOffset * 7);
    return d;
  }
  const weekKey = () => "w:" + iso(dateFor(0));
  const fmtDate = (d) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });

  // ---------- Off günü ----------
  // Programdaki ilk off günü haftalık olarak taşınabilir; antrenmanlar aynı sırayla boş günlere kayar.
  const REST = { title: "Off Day (Tam Dinlenme)", sub: "Dinlenme ve toparlanma günü", rest: true, exercises: [] };
  const baseRests = () => PROGRAM.week.map((w, i) => (w ? -1 : i)).filter((i) => i >= 0);
  function chosenOff() {
    const k = weekKey();
    if (log[k]) return log[k].d;
    const prev = Object.keys(log).filter((x) => x.startsWith("w:") && x < k).sort().pop();
    return prev ? log[prev].d : null;
  }
  function weekPlan() {
    const base = PROGRAM.week;
    const c = chosenOff();
    const rests = baseRests();
    if (c == null || !base[c] || !rests.length) return base.map((w) => w || REST);
    const restSet = new Set(rests);
    restSet.delete(rests[0]);
    restSet.add(c);
    const seq = base.filter(Boolean);
    let k = 0;
    return base.map((_, i) => (restSet.has(i) ? REST : seq[k++] || REST));
  }
  const movableOff = () => {
    const wp = weekPlan();
    const c = chosenOff();
    return c != null && wp[c] === REST ? c : baseRests()[0];
  };

  // ---------- State ----------
  let selected = todayIdx;
  let view = "plan";

  // ---------- İkonlar ----------
  const ICONS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    dumbbell: '<path d="M17.6 12.8a2 2 0 1 0 2.8-2.9l-1.7-1.7a2 2 0 0 0 2.8-2.9l-2.8-2.8a2 2 0 0 0-2.9 2.8l-1.7-1.7a2 2 0 1 0-2.9 2.8z"/><path d="m2.5 21.5 1.4-1.4M20.1 3.9l1.4-1.4"/><path d="M5.3 21.5a2 2 0 1 0 2.9-2.8l1.7 1.7a2 2 0 1 0 2.9-2.8l-6.4-6.4a2 2 0 1 0-2.8 2.9l1.7 1.7a2 2 0 0 0-2.8 2.9z"/><path d="m9.6 14.4 4.8-4.8"/>',
    walk: '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4M4 13h4"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    swap: '<path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    plate: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  };
  const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));

  // ---------- Gün şeridi + off günü ----------
  const weekText = () => (weekOffset === 0 ? "Bu hafta" : weekOffset === -1 ? "Geçen hafta" : weekOffset === 1 ? "Gelecek hafta" : `${weekOffset > 0 ? "+" : ""}${weekOffset} hafta`);
  function renderTabs() {
    const wp = weekPlan();
    $("#dayTabs").innerHTML = DAY_SHORT.map((s, i) => {
      const p = wp[i];
      const cls = ["day", i === selected && "active", i === todayIdx && weekOffset === 0 && "today", p.rest && "rest"].filter(Boolean).join(" ");
      return `<button class="${cls}" data-i="${i}" aria-label="${DAY_NAMES[i]}">
        <span class="d-name">${s}</span>
        <span class="d-num">${dateFor(i).getDate()}</span>
        <span class="d-tag">${p.rest ? "Off" : esc(p.tag)}</span>
      </button>`;
    }).join("");
    $("#weekLabel").innerHTML = `
      <button class="icon-btn" id="wPrev" aria-label="Önceki hafta">${icon("left")}</button>
      <span>${weekText()}</span>
      <button class="icon-btn" id="wNext" aria-label="Sonraki hafta">${icon("right")}</button>`;
    const r = movableOff();
    const rests = wp.map((p, i) => (p.rest ? DAY_NAMES[i] : null)).filter(Boolean);
    $("#offBar").innerHTML = r == null
      ? `<span class="chip">${icon("moon")} Programda off günü yok</span>`
      : `<button class="chip" data-off-open>${icon("moon")} Off: <b>${esc(rests.join(", "))}</b> <span class="chip-act">${icon("swap")} Değiştir</span></button>`;
  }
  $("#dayTabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    selected = +b.dataset.i;
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#weekLabel").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    weekOffset += b.id === "wPrev" ? -1 : 1;
    renderAll();
  });

  // Off günü: alttan açılan panel
  function openSheet() {
    const r = movableOff();
    $("#sheet").innerHTML = `
      <div class="sheet-panel" role="dialog" aria-label="Off günü seç">
        <div class="sheet-grip"></div>
        <h3>${weekText()} hangi gün off?</h3>
        <p class="muted small">Antrenmanlar aynı sırayla diğer günlere kayar:<br>${PROGRAM.week.filter(Boolean).map((p) => esc(p.tag)).join(" → ")}</p>
        <div class="off-pick">${DAY_SHORT.map((s, i) => `<button data-off="${i}" class="${i === r ? "active" : ""}">${s}<small>${dateFor(i).getDate()}</small></button>`).join("")}</div>
        <button class="btn block" data-sheet-close>Vazgeç</button>
      </div>`;
    $("#sheet").hidden = false;
    requestAnimationFrame(() => $("#sheet").classList.add("open"));
  }
  function closeSheet() {
    $("#sheet").classList.remove("open");
    setTimeout(() => ($("#sheet").hidden = true), 200);
  }
  $("#offBar").addEventListener("click", (e) => { if (e.target.closest("[data-off-open]")) openSheet(); });
  $("#sheet").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-off]");
    if (b) {
      log[weekKey()] = { d: +b.dataset.off, u: Date.now() };
      save();
      closeSheet();
      renderAll();
      return;
    }
    if (e.target.closest("[data-sheet-close]") || e.target === $("#sheet")) closeSheet();
  });

  // ---------- Plan view ----------
  function animHTML(id, alt, lazy = true) {
    if (!id) return `<div class="anim noimg"><span>Görsel bulunamadı<br><small>Düzenle sekmesinden seçebilirsin</small></span></div>`;
    const l = lazy ? ' loading="lazy"' : "";
    return `<div class="anim" data-act="pause" role="button" aria-label="Animasyonu durdur / oynat">
      <img src="${imgSrc(id, 0)}" alt="${esc(alt)} başlangıç"${l}>
      <img class="f1" src="${imgSrc(id, 1)}" alt="${esc(alt)} bitiş"${l}>
      <span class="paused-ico">${icon("pause")}</span>
    </div>`;
  }
  // "07.15 · 25–30 dk yürüyüş" → saat + metin
  const splitTime = (s) => { const m = s.match(/^(\d{1,2}[.:]\d{2})\s*[·•\-–]?\s*(.*)$/); return m ? [m[1], m[2]] : ["", s]; };
  function stepHTML(ic, label, text) {
    const [t, rest] = splitTime(text);
    return `<div class="step"><span class="step-ico">${icon(ic)}</span><div><div class="step-label">${label}${t ? ` <span class="step-time">${esc(t)}</span>` : ""}</div><div class="step-text">${esc(rest)}</div></div></div>`;
  }
  function targetHTML(t) {
    if (!t) return "";
    return `<div class="target">
      <div class="target-row">${icon("target")}<div><span class="t-label">Çalışan bölge</span><b>${esc(t.m)}</b></div></div>
      <div class="target-row">${icon("flame")}<div><span class="t-label">Nerede yanmalı</span>${esc(t.f)}</div></div>
      ${t.w ? `<div class="target-warn">${esc(t.w)}</div>` : ""}
    </div>`;
  }
  function renderPlan() {
    const day = weekPlan()[selected];
    const d = dateFor(selected);
    const sec = $("#view-plan");
    const R = PROGRAM.routine;
    const dateTxt = d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });

    if (day.rest) {
      sec.innerHTML = `
        <section class="hero rest">
          <div class="hero-eyebrow">${esc(dateTxt)}</div>
          <div class="rest-ico">${icon("moon")}</div>
          <h2>${esc(day.title)}</h2>
          <p>${esc(day.sub)}. Ağırlık antrenmanı ve eğimli yürüyüş yok.</p>
        </section>`;
      return;
    }

    const totalSets = day.exercises.reduce((a, x) => a + x.sets, 0);
    let html = `
      <section class="hero">
        <div class="hero-eyebrow">${esc(dateTxt)}</div>
        <h2>${esc(day.title)}</h2>
        <div class="stats">
          <span><b>${day.exercises.length}</b> hareket</span>
          <span><b>${totalSets}</b> set</span>
        </div>
        ${R.morning || R.evening ? `<div class="steps">
          ${R.morning ? stepHTML("sun", "Sabah", R.morning) : ""}
          ${R.evening ? stepHTML("dumbbell", "Akşam", R.evening) : ""}
          ${R.after ? stepHTML("walk", "Ardından", R.after) : ""}
        </div>` : ""}
      </section>`;

    day.exercises.forEach((ex, i) => {
      const img = imgFor(ex.en);
      const yt = "https://www.youtube.com/results?search_query=" + encodeURIComponent(ex.en + " nasıl yapılır");
      html += `
      <article class="ex">
        <div class="ex-media">
          ${animHTML(img, ex.tr)}
          <span class="ex-num">${i + 1}</span>
          <span class="ex-target">${ex.sets} × ${esc(ex.reps)}</span>
        </div>
        <div class="ex-body">
          <h3>${esc(ex.tr)}</h3>
          <div class="en">${esc(ex.en)}</div>
          ${ex.desc ? `<p class="ex-desc">${esc(ex.desc)}</p>` : ""}
          ${targetHTML(targetFor(ex.en))}
          <div class="ex-foot">
            <span class="rest-time">${icon("clock")} ${i < 3 ? "75–90 sn" : "60 sn"} dinlenme</span>
            <span class="ex-actions">
              ${img ? `<button class="icon-btn ghost" data-act="zoom" data-img="${esc(img)}" aria-label="Büyüt">${icon("expand")}</button>` : ""}
              <a class="btn sm" href="${yt}" target="_blank" rel="noopener">${icon("play")} Video</a>
            </span>
          </div>
        </div>
      </article>`;
    });

    if (R.after) html += `<div class="finish">${icon("walk")}<div><b>Ağırlık bitti mi?</b><br><span>${esc(R.after)}</span></div></div>`;
    sec.innerHTML = html;
  }

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act]");
    if (!el || !el.closest("main")) return;
    if (el.dataset.act === "pause") { el.classList.toggle("paused"); return; }
    if (el.dataset.act === "zoom") {
      ev.preventDefault();
      const lb = $("#lightbox");
      lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Kapat">${icon("x")}</button>${animHTML(el.dataset.img, "", false)}`;
      lb.hidden = false;
    }
  });
  $("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $("#lightbox").hidden = true; if (!$("#sheet").hidden) closeSheet(); } });

  // ---------- Düzenle ----------
  var draftImgs = { ...stored.imgs };
  var draftTargets = { ...(stored.targets || {}) };
  let aiUndo = null; // Gemini değişikliğinden önceki metin
  let pickFor = null; // görseli değiştirilen hareketin İngilizce adı
  const EDIT_SYS = `Sen bir antrenman programı düzenleyicisisin. Kullanıcının mevcut programını ve istediği değişikliği alırsın, programın GÜNCEL HALİNİN TAMAMINI aynı şablonla geri yazarsın.
Şablon kuralları (birebir uy):
- İlk satırlar isteğe bağlı: "SABAH: ...", "AKŞAM: ...", "SONRA: ...", "OFF: Gün, Gün". Mevcut olanları koru, kullanıcı istemedikçe değiştirme.
- Gün satırı: "# Pazartesi, Perşembe: Başlık". Gün adları Türkçe tam yazılır (Pazartesi, Salı, Çarşamba, Perşembe, Cuma, Cumartesi, Pazar). Bir gün sadece bir kere geçer. Programda olmayan ve OFF yazılmayan günler de off sayılır.
- Hareket satırı: "Türkçe ad | English name | 4x10–12 | Kısa, sade Türkçe açıklama". Set x tekrar örnekleri: 3x12, 4x10–12, 3x30–45 sn, 3x15 (her yön).
- İngilizce ad, mümkünse aşağıdaki listedeki isimlerden biri olsun (görsel eşleşmesi için). İki seçenekli hareket "A / B" diye yazılabilir.
- Kullanıcının istemediği hiçbir şeyi değiştirme. Kullanıcı dizinden rahatsız (diz dostu tut), basit, makine ve dambılla yapılan hareketleri sever.
- Yeni eklediğin her hareket için targets içine çalışan bölgeyi ve nerede yanma hissetmesi gerektiğini yaz.
Sadece şu JSON'u döndür:
{"text":"programın tamamı, satırlar \\n ile","summary":"ne değişti, 1 cümle","targets":{"english name küçük harf":{"m":"Çalışan bölge","f":"Nerede yanmalı","w":"Başka yerde hissederse ne yapsın"}}}`;
  async function aiEditProgram(current, ask) {
    const names = EX_INDEX.map((e) => e[1]).join("; ");
    return gemini(EDIT_SYS, [{ text: `Mevcut program:\n${current}\n\nİstenen değişiklik:\n${ask}\n\nGörseli olan İngilizce hareket adları:\n${names}` }], 0.3);
  }
  function aiCardHTML(txt = "") {
    const gem = modeOf("edit") === "gem";
    return `<h2>${icon("sparkle")} Gemini ile değiştir</h2>
      <p class="muted small">${gem
        ? "Ne değişsin yaz, <b>Gem'de değiştir</b>'e bas: istek ve mevcut program kopyalanır, Gemini açılır. Yapıştır; Gem programın tamamını yeni haliyle yazar. Onu aşağıdaki <b>Program metni</b> kutusuna yapıştır, <b>Önizle</b>, <b>Kaydet</b>."
        : "Ne değişsin, normal konuşur gibi yaz. Gemini programı günceller, aşağıda önizlemesi çıkar; beğenirsen <b>Kaydet</b>'e bas."}</p>
      <textarea id="aiEdit" rows="3" placeholder="Örn: Salı günü dips makinesi yerine başka bir arka kol hareketi koy.&#10;Off günü Pazar olsun, Cuma göğüs yapayım.&#10;Omuz gününe 1 karın hareketi daha ekle, hepsi makinede olsun.">${esc(txt)}</textarea>
      <div class="btn-row ai-actions">
        ${gem
          ? `<a class="btn primary" id="aiGem" href="${esc(gemLink(null))}" target="_blank" rel="noopener">${icon("sparkle")} Gem'de değiştir</a>`
          : `<button class="btn primary" id="aiGo">${icon("sparkle")} Değiştir</button>
             <button class="btn" id="aiUndo" ${aiUndo == null ? "hidden" : ""}>Geri al</button>`}
      </div>
      <div id="aiMsg" class="small" style="margin-top:8px">${!gem && !localStorage.getItem("fitness-gemini-key") ? `<span class="muted">Bunun için <button class="linkbtn" data-goto="settings">Ayarlar</button>'dan Gemini anahtarını gir ya da "Gem ile" moduna geç.</span>` : ""}</div>
      ${modeToggleHTML("edit")}`;
  }
  function editGemPrompt(current, ask) {
    return `Antrenman programımı değiştirmeni istiyorum. Programın TAMAMINI yeni haliyle, aşağıdaki şablonun aynısıyla, tek bir kod bloğu içinde yaz; kod bloğunun dışında kısa bir cümleyle ne değiştiğini söyle.
Şablon kuralları:
- İlk satırlar: "SABAH: ...", "AKŞAM: ...", "SONRA: ...", "OFF: Gün". İstemedikçe değiştirme.
- Gün satırı: "# Pazartesi, Perşembe: Başlık" (Türkçe tam gün adları, her gün bir kere).
- Hareket satırı: "Türkçe ad | English name | 4x10–12 | Kısa, sade Türkçe açıklama". Set x tekrar örnekleri: 3x12, 4x10–12, 3x30–45 sn.
- İngilizce ad yaygın, standart hareket adı olsun (görseli bulunsun diye).
- İstemediğim hiçbir şeyi değiştirme. Dizimi zorlamayan, basit, makine ve dambılla yapılan hareketleri tercih ederim.

Mevcut program:
\`\`\`
${current.trim()}
\`\`\`

İstediğim değişiklik: ${ask || "(buraya yaz)"}`;
  }
  function renderEdit() {
    const sec = $("#view-edit");
    if (!$("#progText")) {
      sec.innerHTML = `
        <div class="card" id="aiCard">${aiCardHTML()}</div>
        <div class="card">
          <h2>Program metni</h2>
          <p class="muted small">Aşağıdaki metin senin programın. Değiştir ya da yenisini şablona göre yapıştır, <b>Önizle</b> ile kontrol et, <b>Kaydet</b>'e bas. Videolar İngilizce addan otomatik bulunur, görseller de otomatik eşleşir (önizlemede değiştirebilirsin).</p>
          <details class="tmpl">
            <summary>Şablon nasıl yazılır?</summary>
<pre>SABAH: 07.15 · 25–30 dk yürüyüş
AKŞAM: 20.00 · 50–55 dk ağırlık
SONRA: Ağırlıktan sonra 15–20 dk yürüyüş
OFF: Cuma

# Pazartesi, Perşembe: Göğüs ve Ön Kol
Türkçe ad | İngilizce ad | 4x10–12 | Kısa açıklama
Çekiç Tutuş Ön Kol | Hammer Curl | 3x12 | Dambılları ...

# Salı, Cumartesi: Sırt ve Arka Kol
...</pre>
            <ul class="rules small">
              <li><b>#</b> ile başlayan satır yeni gün: önce günler (virgülle), iki nokta, sonra başlık. Başlığın ilk kelimesi gün sekmesinde görünür.</li>
              <li>Altındaki her satır bir hareket. Parçaları <b>|</b> ile ayır. Açıklama isteğe bağlı.</li>
              <li><b>İngilizce ad</b> video ve görsel bulmak için kullanılır; iki seçenek varsa <code>Pec Deck Fly / Cable Crossover</code> gibi yaz.</li>
              <li>Set × tekrar: <code>4x10–12</code>, <code>3x15 (her yön)</code>, <code>3x45 sn</code> gibi.</li>
              <li>SABAH / AKŞAM / SONRA satırları isteğe bağlı. Programda yazılmayan günler off sayılır.</li>
            </ul>
          </details>
          <textarea id="progText" spellcheck="false" rows="18"></textarea>
          <div class="edit-actions">
            <button class="btn" id="progPreview">Önizle</button>
            <button class="btn primary" id="progSave">Kaydet</button>
            <button class="btn" id="progCopy">Kopyala</button>
            <button class="btn" id="progReset">Varsayılana dön</button>
          </div>
          <div id="progMsg" class="small" style="margin-top:8px"></div>
        </div>
        <div id="progPrev"></div>`;
      $("#progText").value = stored.text;
    }
  }
  function renderGh() {
    const box = $("#ghCard");
    if (!box) return;
    box.innerHTML = token() ? `
      <h2>GitHub bağlantısı</h2>
      <p class="small"><span class="good">● Bağlı.</span> Kaydet'e basınca program GitHub'daki <code>${PROGRAM_FILE}</code> dosyasına yazılır; telefonun önbelleği silinse de kaybolmaz.</p>
      <button class="btn" id="ghOff">Bağlantıyı kaldır (tüm cihazlardan)</button>` : `
      <h2>GitHub bağlantısı</h2>
      <p class="small">Programın GitHub'a kaydedilmesi için <b>bir kere</b> anahtar gir. Anahtar senin sunucunda saklanır: bir kere girmen yeter, telefonda ve bilgisayarda çalışır.</p>
      <ol class="rules small">
        <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Buraya tıkla</a>, GitHub'a giriş yap.</li>
        <li><b>Token name</b>: "Antrenman". <b>Expiration</b>: "No expiration" (ya da en uzun süre).</li>
        <li><b>Repository access</b> → "Only select repositories" → <b>${REPO.split("/")[1]}</b>.</li>
        <li><b>Permissions</b> → Repository permissions → <b>Contents</b> → "Read and write".</li>
        <li>En alttaki <b>Generate token</b>'a bas, <code>github_pat_…</code> ile başlayan anahtarı kopyala, aşağıya yapıştır.</li>
      </ol>
      <div class="btn-row">
        <input id="ghToken" type="password" autocomplete="off" placeholder="github_pat_..." class="pick-q" style="flex:1;margin:0;min-width:0">
        <button class="btn primary" id="ghConnect">Bağlan</button>
      </div>
      <div id="ghMsg" class="small bad" style="margin-top:6px"></div>`;
  }
  function renderPreview() {
    const res = parseProgram($("#progText").value);
    const box = $("#progPrev");
    if (res.errors.length) {
      box.innerHTML = `<div class="card err"><b>Düzeltilmesi gerekenler:</b><ul class="small">${res.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></div>`;
      return res;
    }
    const seen = new Set();
    let html = "";
    res.week.forEach((w, i) => {
      if (!w || seen.has(w)) return;
      seen.add(w);
      const days = res.week.map((x, k) => (x === w ? DAY_SHORT[k] : null)).filter(Boolean).join(", ");
      html += `<div class="card"><div class="muted small">${esc(days)}</div><h2>${esc(w.title)}</h2>${w.exercises.map((ex) => {
        const id = imgFor(ex.en, draftImgs);
        return `<div class="prev-row">
          ${id ? `<img class="thumb" src="${imgSrc(id, 0)}" alt="" loading="lazy">` : `<div class="thumb none">?</div>`}
          <span class="grow"><b>${esc(ex.tr)}</b><br><span class="muted small">${esc(ex.en)} · ${ex.sets} × ${esc(ex.reps)}</span></span>
          <button class="linkbtn" data-pick="${esc(ex.en)}">görsel</button>
        </div>
        ${pickFor === ex.en ? pickerHTML(ex.en) : ""}`;
      }).join("")}</div>`;
    });
    const off = res.week.map((w, k) => (w ? null : DAY_NAMES[k])).filter(Boolean);
    html = `<div class="card ok-card">✓ Program okundu. Off: <b>${esc(off.join(", ") || "yok")}</b>. Kaydet'e basınca geçerli olur.</div>` + html;
    box.innerHTML = html;
    return res;
  }
  function pickerHTML(en, q = en) {
    const results = search(q, 12);
    return `<div class="picker" data-for="${esc(en)}">
      <input type="search" class="pick-q" value="${esc(q)}" placeholder="İngilizce ara: shrug, curl…">
      <div class="pick-grid">${results.length ? results.map((e) => `<button data-choose="${esc(e.id)}"><img src="${imgSrc(e.id, 0)}" alt="" loading="lazy"><span>${esc(e.name)}</span></button>`).join("") : `<span class="muted small">Sonuç yok</span>`}</div>
    </div>`;
  }
  const msg = (t, cls = "") => { $("#progMsg").className = "small " + cls; $("#progMsg").textContent = t; };
  $("#view-edit").addEventListener("click", async (ev) => {
    if (ev.target.closest("#aiGem")) {
      navigator.clipboard?.writeText(editGemPrompt($("#progText").value, $("#aiEdit").value.trim())).catch(() => {});
      const am = $("#aiMsg");
      am.className = "small good";
      am.textContent = "Kopyalandı. Gemini'de yapıştırıp gönder; Gem'in yazdığı programı (kod bloğunun içini) aşağıdaki Program metni kutusuna yapıştır, Önizle, Kaydet.";
      return;
    }
    const t = ev.target;
    if (t.id === "aiGo") {
      const ask = $("#aiEdit").value.trim();
      const am = (s, c = "") => { $("#aiMsg").className = "small " + c; $("#aiMsg").textContent = s; };
      if (!gemKey()) { am("Önce Kalori sekmesinin altından Gemini anahtarını gir.", "bad"); return; }
      if (ask.length < 5) { am("Ne değişsin, yaz.", "bad"); return; }
      t.disabled = true;
      am("Gemini programı güncelliyor…");
      try {
        const before = $("#progText").value;
        const r = await aiEditProgram(before, ask);
        const res = parseProgram(r.text || "");
        if (res.errors.length) throw new Error("Gemini'nin yazdığı program şablona uymadı (" + res.errors[0] + "). Tekrar dene ya da daha net yaz.");
        aiUndo = before;
        $("#progText").value = r.text.trim() + "\n";
        for (const [en, tg] of Object.entries(r.targets || {})) if (tg && tg.m && tg.f) draftTargets[lc(en.trim())] = { m: String(tg.m), f: String(tg.f), w: String(tg.w || "") };
        if ($("#aiUndo")) $("#aiUndo").hidden = false;
        pickFor = null;
        renderPreview();
        am("✓ " + (r.summary || "Program güncellendi.") + " Aşağıdan kontrol et, beğendiysen Kaydet'e bas.", "good");
        $("#progPrev").scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        am("Değiştirilemedi: " + (e instanceof SyntaxError ? "Gemini'nin cevabı okunamadı, tekrar dene" : e.message), "bad");
      }
      t.disabled = false;
      return;
    }
    if (t.id === "aiUndo") {
      if (aiUndo != null) { $("#progText").value = aiUndo; aiUndo = null; }
      t.hidden = true;
      renderPreview();
      $("#aiMsg").textContent = "Geri alındı.";
      return;
    }
    if (t.id === "progPreview") { pickFor = null; renderPreview(); msg(""); return; }
    if (t.id === "progSave") {
      const res = renderPreview();
      if (res.errors.length) { msg("Kaydedilmedi: önce hataları düzelt.", "bad"); return; }
      const p = { text: $("#progText").value, imgs: draftImgs, targets: draftTargets, savedAt: Date.now() };
      useProgram(p);
      // eski programdan kalan off günü seçimlerini sıfırla: yeni programın OFF günü geçerli olsun
      for (const k of Object.keys(log)) if (k.startsWith("w:")) delete log[k];
      save();
      renderTabs();
      if (!token()) { msg("Sadece bu cihaza kaydedildi. Kalıcı olması için Ayarlar sekmesinden GitHub'a bağlan, sonra tekrar Kaydet'e bas.", "bad"); return; }
      t.disabled = true;
      msg("GitHub'a kaydediliyor…");
      pushProgram(p)
        .then(() => msg("✓ GitHub'a kaydedildi. Program sekmesinde yeni program görünüyor.", "good"))
        .catch((e) => msg("Bu telefona kaydedildi ama GitHub'a kaydedilemedi: " + e.message, "bad"))
        .finally(() => { t.disabled = false; });
      return;
    }
    if (t.id === "progCopy") {
      navigator.clipboard?.writeText($("#progText").value).then(() => msg("Kopyalandı.", "good"), () => msg("Kopyalanamadı, elle seç.", "bad"));
      return;
    }
    if (t.id === "progReset") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Emin misin? Tekrar bas"; return; }
      t.removeAttribute("data-confirm"); t.textContent = "Varsayılana dön";
      $("#progText").value = DEFAULT_PROGRAM;
      draftImgs = {};
      draftTargets = {};
      pickFor = null;
      renderPreview();
      msg("Varsayılan program yüklendi. Geçerli olması için Kaydet'e bas.");
      return;
    }
    const pk = t.closest("[data-pick]");
    if (pk) { pickFor = pickFor === pk.dataset.pick ? null : pk.dataset.pick; renderPreview(); return; }
    const ch = t.closest("[data-choose]");
    if (ch) {
      const en = ch.closest(".picker").dataset.for;
      draftImgs[lc(en.trim())] = ch.dataset.choose;
      pickFor = null;
      renderPreview();
      msg("Görsel seçildi. Geçerli olması için Kaydet'e bas.");
    }
  });
  let qTimer = null;
  $("#view-edit").addEventListener("input", (ev) => {
    if (!ev.target.classList.contains("pick-q")) return;
    const pk = ev.target.closest(".picker");
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      const q = ev.target.value;
      pk.querySelector(".pick-grid").outerHTML = $(".pick-grid", Object.assign(document.createElement("div"), { innerHTML: pickerHTML(pk.dataset.for, q) })).outerHTML;
    }, 250);
  });

  // ---------- Kalori (gün sonu raporu, günlük sohbet; Gemini ile) ----------
  const PROFILE_KEY = "fitness-profile-v1";   // { sex, age, height, weight, goal }
  const CAL_KEY = "fitness-cal-v1";           // { "2026-12-18": { text, foods, acts, intake, burn, base, deficit, note, u } }
  const CHAT_KEY = "fitness-chat-v1";         // eski: güne göre sohbetler (konuşmalara taşınır)
  const THREAD_KEY = "fitness-threads-v1";    // { id: { id, kind: "food"|"genel", created, msgs: [ {r:"u", t, meal?, imgs, ts} | {r:"m", d|x, ts} ] } }
  const ACTIVE_KEY = "fitness-active-thread"; // { food: id, genel: id }
  const GEM_KEY = "fitness-gemini-key";
  const GEM_MODEL_KEY = "fitness-gemini-model";
  const GEM_MODELS = ["gemini-flash-latest", "gemini-2.5-flash"];
  let profile = readJSON(PROFILE_KEY) || {};
  let cal = readJSON(CAL_KEY) || {};
  let threads = readJSON(THREAD_KEY) || {};
  // Eski güne göre sohbetleri tek bir "Ne yesem?" konuşmasına taşı
  function migrateChats(old) {
    const msgs = Object.values(old || {}).flat().filter((m) => m && m.ts).sort((a, b) => a.ts - b.ts);
    if (!msgs.length) return null;
    return { id: "food-eski", kind: "food", created: msgs[0].ts, msgs };
  }
  if (!Object.keys(threads).length) { const mt = migrateChats(readJSON(CHAT_KEY)); if (mt) threads[mt.id] = mt; }
  let calDate = iso(today);
  const gemKey = () => localStorage.getItem(GEM_KEY);
  const n0 = (x) => Math.round(+x || 0);
  const fmt = (x) => n0(x).toLocaleString("tr-TR");
  const profileOk = () => profile.sex && profile.age > 0 && profile.height > 0 && profile.weight > 0;
  // Mifflin-St Jeor: hiç hareket etmeden yakılan
  const bmrOf = (p) => n0(10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === "e" ? 5 : -161));
  // Günlük temel yakım: BMR × 1.2 (oturarak geçen gün). Adım ve spor bunun üstüne eklenir.
  const baseBurn = (p) => n0(bmrOf(p) * 1.2);

  // ---------- Sunucu kaydı (api.php, SiteGround) ----------
  // Sunucu varsa her şey orada saklanır (telefon/PC aynı, tarayıcı temizlense de silinmez).
  // Sunucu yoksa (localhost) bu cihazda saklanır.
  let server = null; // null: bilinmiyor, true/false
  let syncErr = "";
  async function api(a, body) {
    const r = await fetch("api.php?a=" + a, body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error((j && j.e) || "Sunucu hatası " + r.status);
    return j;
  }
  const keepLocal = () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    localStorage.setItem(CAL_KEY, JSON.stringify(cal));
    try { localStorage.setItem(THREAD_KEY, JSON.stringify(threads)); } catch { /* görseller sığmazsa sadece sunucuda kalır */ }
  };
  function push(a, body) {
    keepLocal();
    if (!server) return Promise.resolve();
    return api(a, body).then(() => { if (syncErr) { syncErr = ""; renderSync(); } }).catch((e) => { syncErr = e.message; renderSync(); });
  }
  const saveProfile = () => push("profile", { profile });
  const saveCalDay = (k) => push("calday", { date: k, day: cal[k] || null });
  function saveThread(id) {
    keepLocal();
    if (!server) return Promise.resolve();
    return api("thread", { thread: threads[id] }).then((j) => {
      if (syncErr) { syncErr = ""; renderSync(); }
      const t = threads[id];
      if (j.thread && t && j.thread.msgs.length !== t.msgs.length) {
        Object.assign(t, j.thread); // aynı nesne kalsın (gönderim sürerken referans bozulmasın)
        keepLocal();
        if (!busy[t.kind]) rerenderChat(t.kind);
      }
    }).catch((e) => { syncErr = e.message; renderSync(); });
  }
  // İki listedeki mesajları birleştir (sunucudakiyle aynı mantık)
  function mergeMsgs(a, b) {
    const seen = new Set(), out = [];
    for (const m of [...a, ...b]) {
      const key = `${m.r}|${m.ts}|${JSON.stringify(m.t ?? m.x ?? m.d ?? "")}`;
      if (seen.has(key)) continue;
      seen.add(key); out.push(m);
    }
    return out.sort((x, y) => x.ts - y.ts);
  }

  // ---------- Cihazlar arası ayarlar (off günü, modlar, açık sohbet, model, Gemini anahtarı) ----------
  const SET_U_KEY = "fitness-settings-u";
  let setU = readJSON(SET_U_KEY) || {};
  const asObj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const SETTINGS = {
    log: { get: () => log, set: (v) => { log = asObj(v); localStorage.setItem(STORE_KEY, JSON.stringify(log)); }, has: () => Object.keys(log).length > 0 },
    modes: { get: () => modes, set: (v) => { modes = asObj(v); localStorage.setItem(MODE_KEY, JSON.stringify(modes)); }, has: () => Object.keys(modes).length > 0 },
    active: { get: () => active, set: (v) => { active = asObj(v); localStorage.setItem(ACTIVE_KEY, JSON.stringify(active)); }, has: () => Object.keys(active).length > 0 },
    model: { get: () => localStorage.getItem(GEM_MODEL_KEY) || "", set: (v) => (v ? localStorage.setItem(GEM_MODEL_KEY, v) : localStorage.removeItem(GEM_MODEL_KEY)), has: () => !!localStorage.getItem(GEM_MODEL_KEY) },
    ghToken: { get: () => localStorage.getItem(TOKEN_KEY) || "", set: (v) => (v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY)), has: () => !!localStorage.getItem(TOKEN_KEY) },
    gemKey: { get: () => localStorage.getItem(GEM_KEY) || "", set: (v) => (v ? localStorage.setItem(GEM_KEY, v) : localStorage.removeItem(GEM_KEY)), has: () => !!localStorage.getItem(GEM_KEY) },
  };
  function shareSetting(k) {
    setU[k] = Date.now();
    localStorage.setItem(SET_U_KEY, JSON.stringify(setU));
    if (server) api("setting", { k, v: SETTINGS[k].get(), u: setU[k] }).catch((e) => { syncErr = e.message; renderSync(); });
  }
  function applySettings(s) {
    for (const k of Object.keys(SETTINGS)) {
      const e = s && s[k];
      const mine = setU[k] || 0;
      if (e && (e.u || 0) > mine) { SETTINGS[k].set(e.v); setU[k] = e.u; }
      else if ((e && mine > (e.u || 0)) || (!e && SETTINGS[k].has())) {
        // bu cihazdaki daha yeni (ya da sunucuda hiç yok): yukarı gönder
        if (!mine) setU[k] = Date.now();
        api("setting", { k, v: SETTINGS[k].get(), u: setU[k] }).catch(() => {});
      }
    }
    localStorage.setItem(SET_U_KEY, JSON.stringify(setU));
  }
  async function syncLoad() {
    try {
      const d = await api("load");
      server = true;
      // Bu cihazda olup sunucuda olmayanları (ilk geçiş) sunucuya taşı
      if (d.profile) profile = d.profile; else if (profileOk()) api("profile", { profile }).catch(() => {});
      const sc = d.cal || {};
      for (const [k, v] of Object.entries(cal)) if (!sc[k] || (sc[k].u || 0) < (v.u || 0)) { sc[k] = v; api("calday", { date: k, day: v }).catch(() => {}); }
      cal = sc;
      const st = d.threads || {};
      if (!Object.keys(st).length) { const mt = migrateChats(d.chats); if (mt) { st[mt.id] = mt; api("thread", { thread: mt }).catch(() => {}); } }
      // Bu cihazda olup sunucuda olmayan mesajları birleştirip sunucuya yaz (yerel görseller hariç)
      for (const [id, t] of Object.entries(threads)) {
        if (t.msgs.some((m) => (m.imgs || []).some((x) => x.startsWith("data:")))) continue;
        const sv = st[id];
        const svKeys = new Set((sv?.msgs || []).map((m) => m.r + "|" + m.ts));
        if (!sv || t.msgs.some((m) => !svKeys.has(m.r + "|" + m.ts))) {
          st[id] = sv ? { ...sv, msgs: mergeMsgs(sv.msgs, t.msgs) } : t;
          api("thread", { thread: st[id] }).catch(() => {});
        }
      }
      // Gönderim sürüyorsa o konuşmanın nesnesini koru
      for (const [id, t] of Object.entries(threads)) if (busy[t.kind] && st[id]) { Object.assign(t, { ...st[id], msgs: mergeMsgs(st[id].msgs, t.msgs) }); st[id] = t; }
      threads = st;
      applySettings(d.settings || {});
      keepLocal();
    } catch { server = false; }
    rerenderKeep();
  }
  // Yazılmakta olan metinleri kaybetmeden ekranı yenile
  function rerenderKeep() {
    const ids = ["calText", "chatText-food", "chatText-genel", "mIntake", "mExtra", "aiEdit", "gemToken"];
    const vals = Object.fromEntries(ids.map((i) => [i, $("#" + i)?.value]));
    const y = window.scrollY;
    if (view !== "edit") renderAll(); else renderTabs();
    for (const [i, v] of Object.entries(vals)) if (v != null && $("#" + i)) $("#" + i).value = v;
    window.scrollTo(0, y);
  }
  // Sekmeye/uygulamaya geri dönünce sunucudan yenile (diğer cihazda yazılanlar gelsin)
  let lastSync = Date.now();
  function resync() {
    if (Date.now() - lastSync < 4000 || busy.food || busy.genel) return;
    lastSync = Date.now();
    syncLoad();
  }
  const imgURL = (x) => (x.startsWith("data:") ? x : "api.php?a=img&id=" + x);
  function renderSync() {
    const el = $("#syncNote");
    if (!el) return;
    el.className = "sync-note small " + (syncErr ? "bad" : "muted");
    el.textContent = syncErr ? "Sunucuya kaydedilemedi: " + syncErr + " (bu cihazda duruyor, tekrar dene)"
      : server ? "✓ Kayıtlar sunucuda; telefon ve bilgisayar eşit (uygulamaya dönünce yenilenir)."
      : server === false ? "Sunucu yok: kayıtlar sadece bu cihazda." : "";
  }

  // ---------- Gemini ----------
  const SYS = `Sen bir beslenme ve kalori hesaplama asistanısın. Kullanıcı gün sonunda o gün yediklerini, attığı adımı ve yaptığı sporu Türkçe anlatır.
Görevin:
1) Yediği/içtiği her şeyi ayrı kalem olarak yaz, Türkiye'deki tipik porsiyonlara göre makul kalori ve protein tahmini yap. Miktar belirtilmemişse orta porsiyon say. Yağ, şeker, sos gibi gizli kalorileri unutma.
2) Hareketleri ayrı kalem yaz: adımlar, yürüyüş (eğim/hız varsa hesaba kat), ağırlık antrenmanı vb. Kullanıcının kilosuna göre MET mantığıyla SADECE EK yakımı yaz (dinlenme metabolizması ayrıca hesaplanıyor, onu ekleme). Adım sayısı verilip ayrıca yürüyüş de anlatıldıysa aynı yürüyüşü iki kere sayma.
3) Kısa (1-2 cümle) samimi bir yorum ve yarın için bir öneri yaz.
Sadece şu JSON'u döndür:
{"foods":[{"name":"...","kcal":0,"protein":0}],"activities":[{"name":"...","kcal":0}],"note":"..."}`;

  const gemModels = () => { const m = localStorage.getItem(GEM_MODEL_KEY); return m ? [m, ...GEM_MODELS.filter((x) => x !== m)] : GEM_MODELS; };
  // parts: tek kullanıcı mesajı; ya da contents: [{role, parts}] (sohbet)
  async function gemini(sys, parts, temperature = 0.2, contents = null, json = true) {
    let lastErr = null;
    for (const model of gemModels()) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": gemKey() },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: contents || [{ role: "user", parts }],
          generationConfig: json ? { responseMimeType: "application/json", temperature } : { temperature },
        }),
      });
      if (r.status === 404) { lastErr = new Error("Model bulunamadı"); continue; }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        const m = j.error?.message || "";
        if (r.status === 400 && /api key/i.test(m)) throw new Error("Anahtar geçersiz");
        if (r.status === 403) throw new Error("Anahtarın izni yok");
        if (r.status === 429) throw new Error("Limit doldu, biraz sonra tekrar dene");
        if (r.status === 413) throw new Error("Görsel çok büyük");
        throw new Error(m || "Gemini hatası " + r.status);
      }
      const out = (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || "").join("");
      if (!json) { if (!out.trim()) throw new Error("Boş cevap geldi, tekrar dene"); return out; }
      return JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    }
    throw lastErr || new Error("Gemini'ye ulaşılamadı");
  }
  const profileLine = () => `Profil: ${profile.sex === "e" ? "Erkek" : "Kadın"}, ${profile.age} yaş, ${profile.height} cm, ${profile.weight} kg. Hiç hareket etmeden günlük yakımı ~${fmt(baseBurn(profile))} kcal.`;
  function askGemini(text) {
    const talk = msgsOn(calDate, "food").filter((m) => m.t).map((m) => `- ${m.meal ? m.meal + ": " : ""}${m.t}`).join("\n");
    return gemini(SYS, [{ text: `${profileLine()}\nTarih: ${calDate}.\nGün sonu anlatımı:\n${text}${talk ? `\n\n(Bilgi: gün içinde "Ne yesem?" sohbetinde şunları yazmıştı, anlatımda eksik kalan yemek varsa dikkate al ama iki kere sayma:\n${talk})` : ""}` }]);
  }

  // ---------- Sohbetler ----------
  // Her tür ("food": Ne yesem?, "genel": Sohbet) için kesintisiz tek bir konuşma; mesajlar tarihli saklanır.
  // "Yeni sohbet" hafızayı sıfırlar: yeni konuşma başlar, eskiler Geçmiş'te kalır.
  const KINDS = {
    food: { title: "Ne yesem?", mode: "ask" },
    genel: { title: "Sohbet", mode: "genel" },
  };
  const MEMORY = 40; // Gemini'ye giden son mesaj sayısı
  const MEALS = ["Kahvaltı", "Öğle", "Akşam", "Ara öğün"];
  const mealNow = () => { const h = new Date().getHours(); return h < 11 ? "Kahvaltı" : h < 16 ? "Öğle" : h < 22 ? "Akşam" : "Ara öğün"; };
  let askMeal = mealNow();
  const pend = { food: [], genel: [] };       // eklenmiş, henüz gönderilmemiş görseller: [{ mime, data, url }]
  const busy = { food: false, genel: false };
  const showAll = { food: false, genel: false };
  const histOpen = { food: false, genel: false };
  let active = readJSON(ACTIVE_KEY) || {};

  const saveActive = () => { localStorage.setItem(ACTIVE_KEY, JSON.stringify(active)); shareSetting("active"); };
  const msgDay = (m) => iso(new Date(m.ts));
  const threadsOf = (kind) => Object.values(threads).filter((t) => t.kind === kind).sort((a, b) => b.created - a.created);
  function activeThread(kind, create) {
    let t = threads[active[kind]];
    if (!t || t.kind !== kind) t = threadsOf(kind)[0];
    if (!t && create) {
      t = { id: `${kind}-${Date.now().toString(36)}`, kind, created: Date.now(), msgs: [] };
      threads[t.id] = t;
    }
    if (t && active[kind] !== t.id) { active[kind] = t.id; localStorage.setItem(ACTIVE_KEY, JSON.stringify(active)); } // otomatik seçim: paylaşılmaz
    return t || null;
  }
  // Bir günde yazılan kullanıcı mesajları (tüm konuşmalardan)
  const msgsOn = (d, kind) => Object.values(threads).filter((t) => !kind || t.kind === kind)
    .flatMap((t) => t.msgs).filter((m) => m.r === "u" && msgDay(m) === d).sort((a, b) => a.ts - b.ts);

  const SYS_FOOD = `Sen kilo vermeye çalışan, ağırlık antrenmanı yapan birine yemek seçiminde yardım eden bir beslenme asistanısın. Kullanıcıyla günlerce süren tek bir sohbet içindesin: her mesajın başında [tarih saat · öğün] yazar, önceki mesajları hatırla. Her gün yeni bir kalori bütçesi başlar. Kullanıcı Türkçe yazar; bazen menü, market rafı, yemek uygulaması ya da tabak ekran görüntüsü/fotoğrafı yollar.
Kurallar:
- Görseldeki ya da yazılan seçenekleri tek tek değerlendir. Seçenek yoksa ve "ne yesem / ne kadar yesem" diye soruyorsa, Türkiye'de kolay bulunan, ev yemeği ağırlıklı 3-4 öneri sen üret.
- Her seçenek için NE KADAR yemesi gerektiğini somut ölç: "1 tabak (~250 g)", "yarım kase", "1 kepçe", "2 ince dilim ekmek", "1 avuç" gibi. Garnitür, ekmek, yoğurt, salata, içecek dahil öğünün tamamını yaz.
- Kalori açığı hedefini ve O GÜNÜN kalan bütçesini gözet; aynı gün içinde "şunu yedim" dediklerini bütçeden düş. Proteini yüksek, doyurucu, yağı/şekeri makul olanı öne çıkar. Yasaklama yapma, gerekirse porsiyonu küçült.
- Seçenekleri en iyiden kötüye sırala. verdict sadece şunlardan biri: "en iyi", "olur", "az ye", "kaçın".
- Takip sorusunda (ör. "peki pilavı hiç yemesem?", "tatlı yiyebilir miyim?") seçenek listesi gerekmiyorsa options boş olabilir; answer'da net cevap ver (en fazla 5-6 cümle).
- Kalori ve protein tahminleri Türkiye'deki tipik porsiyonlara göre makul olsun.
- Önceki günler hakkında bilgi işe yarıyorsa kısaca değin (ör. "dün açık iyiydi", "dün tatlı yemiştin, bugün biraz dikkat"). Her mesajda tekrar etme, suçlayıcı olma.
Sadece şu JSON'u döndür:
{"answer":"net cevap","options":[{"name":"...","portion":"...","kcal":0,"protein":0,"verdict":"en iyi","why":"kısa sebep"}],"tip":"kısa ek öneri (yoksa boş)"}`;

  const SYS_GENEL = `Sen kullanıcının kişisel asistanısın; her konuda sohbet edebilirsin (spor, sağlık, beslenme, günlük hayat, ders, teknoloji, ne olursa). Kullanıcıyla günlerce süren tek bir sohbet içindesin: her mesajın başında [tarih saat] yazar, önceki mesajları hatırla.
- Türkçe, samimi ve net konuş. Gerektiği kadar uzun yaz; kısa soruya kısa cevap ver.
- Biçim: düz metin; gerekirse **kalın** ve "- " ile başlayan maddeler kullan. Başlık (#) ve tablo kullanma.
- Spor/sağlık sorularında kullanıcının bilgilerini (aşağıda) dikkate al. Dizinden rahatsız; dizi zorlamayan öneriler ver.
- Ağrı, sakatlık, ilaç gibi konularda genel ve güvenli bilgi ver; teşhis koyma. Ağrı şiddetliyse, şişlik/kilitlenme/basamayacak durum varsa ya da birkaç günde geçmiyorsa doktora veya fizyoterapiste gitmesini açıkça söyle; acil belirtileri belirt.`;

  function budgetInfo(k = calDate) {
    const goal = +profile.goal || 500;
    const r = cal[k];
    const target = baseBurn(profile) + 300 - goal; // ortalama bir günde ~300 kcal ek hareket varsayımı
    return { goal, target, eaten: r ? r.intake : null };
  }
  // Önceki günlerin kısa özeti (sohbetin bağlamı için)
  const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  function pastDays(k, n = 3) {
    const out = [];
    for (let i = 1; i <= n; i++) {
      const d = shiftDay(k, -i);
      const r = cal[d];
      const said = msgsOn(d, "food").filter((m) => m.t).map((m) => `${m.meal ? m.meal + ": " : ""}${cut(m.t, 120)}`);
      if (!r && !said.length) continue;
      let line = `- ${longDate(d)}:`;
      if (r) line += ` ${r.intake} kcal yedi, ${r.burn} kcal yaktı, ${r.deficit >= 0 ? r.deficit + " kcal açık" : -r.deficit + " kcal fazla"}. Yedikleri: ${cut(r.foods.map((f) => f.name).join(", "), 220)}.`;
      if (said.length) line += ` "Ne yesem?"de yazdıkları: ${cut(said.join(" | "), 300)}`;
      out.push(line);
    }
    return out.join("\n");
  }
  const todayWorkout = () => { if (weekOffset !== 0) return ""; const w = weekPlan()[todayIdx]; return w.rest ? "off günü (dinlenme)" : w.title; };
  function sysFor(kind) {
    const k = iso(today);
    const b = budgetInfo(k);
    const r = cal[k];
    const now = new Date().toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    const pd = pastDays(k);
    if (kind === "food") return `${SYS_FOOD}

Bağlam:
${profileLine()}
Günlük kalori açığı hedefi: ${b.goal} kcal. Buna göre günlük yemesi gereken yaklaşık: ${fmt(b.target)} kcal.
Şu an: ${now}. Bugünkü antrenman: ${todayWorkout() || "bilinmiyor"}.
${r ? `Bugünün kayıtlı gün sonu raporu: ${fmt(r.intake)} kcal yemiş (${r.foods.map((f) => f.name).join(", ")}). Kalan bütçe ~${fmt(b.target - r.intake)} kcal.` : "Bugün için gün sonu kaydı yok; bugün sohbette yediğini söylediklerini hesaba kat."}
${pd ? `Önceki günlerin özeti:\n${pd}` : "Önceki günlerden kayıt yok."}`;
    const days = PROGRAM.week.map((w, i) => (w ? `${DAY_NAMES[i]}: ${w.title}` : `${DAY_NAMES[i]}: off`)).join("; ");
    return `${SYS_GENEL}

Kullanıcı hakkında:
${profileOk() ? profileLine() : "(profil girilmemiş)"}
Kilo veriyor; günlük kalori açığı hedefi ${b.goal} kcal. Haftalık program: ${days}. Sabah ve antrenman sonrası eğimli yürüyüş yapıyor.
Şu an: ${now}. Bugünkü antrenman: ${todayWorkout() || "bilinmiyor"}.
${pd ? `Son günlerin beslenme özeti:\n${pd}` : ""}`;
  }

  // Kayıtlı görseli Gemini'ye göndermek için base64'e çevir
  async function imgB64(x) {
    if (x.startsWith("data:")) return x.split(",")[1];
    const b = await fetch(imgURL(x)).then((r) => { if (!r.ok) throw new Error("görsel"); return r.blob(); });
    return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.readAsDataURL(b); });
  }
  const stamp = (ts) => new Date(ts).toLocaleString("tr-TR", { day: "numeric", month: "short", weekday: "short", hour: "2-digit", minute: "2-digit" });
  async function chatContents(all) {
    const list = all.slice(-MEMORY);
    // Son 4 görsel gerçekten gönderilir, daha eskileri metinle belirtilir (önceki cevaplar zaten içeriyor)
    const withImg = [];
    list.forEach((m, i) => (m.imgs || []).forEach((x) => withImg.push(i + "|" + x)));
    const sendSet = new Set(withImg.slice(-4));
    const contents = [];
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m.r === "u") {
        const parts = [{ text: `[${stamp(m.ts)}${m.meal ? " · " + m.meal : ""}] ${m.t || "(Sadece görsel gönderdi)"}` }];
        let skipped = 0;
        for (const x of m.imgs || []) {
          if (sendSet.has(i + "|" + x)) { try { parts.push({ inline_data: { mime_type: "image/jpeg", data: await imgB64(x) } }); } catch { skipped++; } }
          else skipped++;
        }
        if (skipped) parts.push({ text: `(${skipped} görsel daha göndermişti)` });
        const last = contents[contents.length - 1];
        if (last && last.role === "user") last.parts.push(...parts); else contents.push({ role: "user", parts });
      } else if (m.r === "m") {
        if (!contents.length) continue; // konuşma kullanıcıyla başlamalı
        contents.push({ role: "model", parts: [{ text: m.d ? JSON.stringify(m.d) : String(m.x || "") }] });
      }
    }
    return contents;
  }
  async function sendMsg(kind, text) {
    const t = activeThread(kind, true);
    const pending = pend[kind];
    let ids = pending.map((im) => im.url);
    if (server) ids = await Promise.all(pending.map((im) => api("img", { data: im.data }).then((r) => r.id)));
    t.msgs.push({ r: "u", t: text, ...(kind === "food" ? { meal: askMeal } : {}), imgs: ids, ts: Date.now() });
    pend[kind] = [];
    saveThread(t.id);
    rerenderChat(kind, true);
    const contents = await chatContents(t.msgs);
    if (kind === "food") {
      const d = await gemini(sysFor(kind), null, 0.4, contents);
      t.msgs.push({ r: "m", d: { answer: String(d.answer || ""), options: Array.isArray(d.options) ? d.options : [], tip: String(d.tip || "") }, ts: Date.now() });
    } else {
      const x = await gemini(sysFor(kind), null, 0.7, contents, false);
      t.msgs.push({ r: "m", x: String(x || "").trim(), ts: Date.now() });
    }
    saveThread(t.id);
  }

  // Fotoğrafı küçültüp base64'e çevir (en uzun kenar 1280 px)
  function shrink(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
        res({ mime: "image/jpeg", data: url.split(",")[1], url });
      };
      img.onerror = () => rej(new Error("Görsel açılamadı"));
      img.src = URL.createObjectURL(file);
    });
  }
  const VERD = { "en iyi": "best", olur: "ok", "az ye": "less", "kaçın": "avoid" };
  function askResultHTML(r) {
    if (!r) return "";
    const opts = (r.options || []).map((o) => {
      const v = String(o.verdict || "").toLocaleLowerCase("tr-TR");
      return `<div class="opt ${VERD[v] || "ok"}">
        <div class="opt-top"><b>${esc(o.name)}</b><span class="verdict">${esc(o.verdict || "")}</span></div>
        ${o.portion ? `<div class="opt-portion">${icon("plate")} ${esc(o.portion)}</div>` : ""}
        <div class="opt-meta">~${fmt(o.kcal)} kcal · ${fmt(o.protein)} g protein</div>
        ${o.why ? `<div class="opt-why">${esc(o.why)}</div>` : ""}
      </div>`;
    }).join("");
    return `<div class="ask-answer">
      ${r.answer ? `<p class="cal-note">${icon("sparkle")} ${esc(r.answer)}</p>` : ""}
      ${opts}
      ${r.tip ? `<p class="muted small" style="margin:10px 0 0">${esc(r.tip)}</p>` : ""}
    </div>`;
  }
  // Basit biçim: **kalın**, "- " maddeler, satır sonları
  function textHTML(s) {
    const lines = esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split("\n");
    let html = "", inList = false;
    for (const l of lines) {
      const m = l.match(/^\s*[-•*]\s+(.*)$/);
      if (m) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${m[1]}</li>`; continue; }
      if (inList) { html += "</ul>"; inList = false; }
      html += l.trim() ? `<p>${l}</p>` : "";
    }
    return html + (inList ? "</ul>" : "");
  }
  const hhmm = (ts) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  function chatHTML(kind) {
    const t = activeThread(kind, false);
    const all = t ? t.msgs : [];
    if (!all.length && !busy[kind]) return `<p class="muted small chat-empty">${kind === "food" ? "Henüz mesaj yok. Seçenekleri yaz ya da fotoğraf ekle." : "Henüz mesaj yok. Aklına ne gelirse sor: \"dizim ağrıyor ne yapmalıyım?\", \"bugün antrenmana gitmesem olur mu?\"..."}</p>`;
    const LIMIT = 30;
    const list = showAll[kind] ? all : all.slice(-LIMIT);
    let html = all.length > list.length ? `<button class="linkbtn chat-more" data-chat-more="${kind}">Daha eski ${all.length - list.length} mesajı göster</button>` : "";
    let lastDay = "";
    for (const m of list) {
      const d = msgDay(m);
      if (d !== lastDay) { html += `<div class="chat-day"><span>${esc(dayLabel(d))}</span></div>`; lastDay = d; }
      html += m.r === "u"
        ? `<div class="msg me"><div class="bubble">
            ${m.imgs?.length ? `<div class="msg-imgs">${m.imgs.map((x) => `<img src="${esc(imgURL(x))}" alt="" loading="lazy" data-zoom-img="${esc(imgURL(x))}">`).join("")}</div>` : ""}
            ${m.t ? `<div>${esc(m.t)}</div>` : ""}
            <span class="msg-time">${m.meal ? esc(m.meal) + " · " : ""}${hhmm(m.ts)}</span></div></div>`
        : `<div class="msg ai">${m.d ? askResultHTML(m.d) : `<div class="ai-text">${textHTML(m.x || "")}</div>`}<span class="msg-time">${hhmm(m.ts)}</span></div>`;
    }
    if (busy[kind]) html += `<div class="msg ai"><p class="cal-note typing">${icon("sparkle")} Gemini düşünüyor…</p></div>`;
    return html;
  }
  function threadRange(t) {
    if (!t.msgs.length) return "boş";
    const a = msgDay(t.msgs[0]), b = msgDay(t.msgs[t.msgs.length - 1]);
    const f = (d) => new Date(d + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
    return a === b ? f(a) : `${f(a)} – ${f(b)}`;
  }
  function histHTML(kind) {
    const list = threadsOf(kind);
    if (!list.length) return `<p class="muted small">Henüz konuşma yok.</p>`;
    const cur = activeThread(kind, false);
    return list.map((t) => `<button class="thread-row ${cur && t.id === cur.id ? "active" : ""}" data-chat-open="${t.id}">
        <span>${esc(threadRange(t))}</span><span class="muted small">${t.msgs.filter((m) => m.r === "u").length} mesaj${cur && t.id === cur.id ? " · şu anki" : ""}</span>
      </button>`).join("");
  }

  // ---------- Gem (Gemini uygulamasında, Pro hesapla) ----------
  const GEM_HOME = "https://gemini.google.com/app";
  const isGemURL = (u) => /^https:\/\/gemini\.google\.com\//.test(u || "");
  // Önce o türün devam eden Gemini sohbeti, yoksa Gem, yoksa Gemini ana sayfası
  const gemLink = (kind) => (kind && isGemURL(profile.gemChats?.[kind]) ? profile.gemChats[kind] : isGemURL(profile.gemUrl) ? profile.gemUrl : GEM_HOME);
  function gemInstructions() {
    const b = budgetInfo(iso(today));
    const days = PROGRAM.week.map((w, i) => (w ? `${DAY_NAMES[i]}: ${w.title}` : `${DAY_NAMES[i]}: off`)).join("; ");
    return `Sen benim kişisel beslenme ve antrenman asistanımsın. Türkçe, samimi ve kısa konuş. Bunun dışında her konuda da sohbet edebiliriz.

Hakkımda:
- ${profile.sex === "e" ? "Erkek" : "Kadın"}, ${profile.age} yaş, ${profile.height} cm, ${profile.weight} kg.
- Kilo veriyorum. Günlük kalori açığı hedefim ${b.goal} kcal. Hiç hareket etmeden günde ~${baseBurn(profile)} kcal yakıyorum; ortalama bir günde ~${b.target} kcal yemem gerekiyor.
- Ağırlık antrenmanı yapıyorum (${days}). Sabah ve antrenman sonrası eğimli yürüyüş yapıyorum. Dizimi zorlamayan, basit, makine ve dambılla yapılan hareketleri tercih ediyorum.

Bu sohbet günlerce sürebilir: mesajlarımın başındaki [Antrenman sitesi · tarih ...] satırından hangi günde olduğumuzu anla; her gün yeni bir kalori bütçesi başlar.

Yemek sorduğumda:
- Yazdığım ya da fotoğrafını/ekran görüntüsünü attığım seçenekleri tek tek değerlendir, en iyiden kötüye sırala ve her birine "en iyi / olur / az ye / kaçın" de.
- Her seçenek için NE KADAR yemem gerektiğini somut söyle: "1 tabak (~250 g)", "yarım kase", "1 kepçe", "2 ince dilim ekmek", "1 avuç" gibi. Ekmek, yoğurt, salata, içecek dahil öğünün tamamını yaz. Yaklaşık kalori ve protein ver.
- Seçenek vermezsem Türkiye'de kolay bulunan, ev yemeği ağırlıklı 3-4 öneri ver.
- Aynı gün içinde "şunu yedim" dediklerimi aklında tut, kalan bütçemi buna göre hesapla. Proteini yüksek, doyurucu olanı öne çıkar; yasaklama, gerekirse porsiyonu küçült.

Ağrı, sakatlık gibi sağlık sorularında genel ve güvenli bilgi ver, teşhis koyma; ciddi belirti varsa ya da geçmiyorsa doktora/fizyoterapiste gitmemi söyle.

"Gün sonu" dediğimde:
- O gün sohbette yediğimi söylediğim her şeyi miktarıyla, attığım adımı ve yaptığım sporu madde madde, sade bir liste olarak yaz. En sonda ayrı bir satırda TAM şu biçimde yaz: "TOPLAM ALINAN: ... kcal · EK YAKIM: ... kcal" (EK YAKIM = sadece spor ve adımlar, dinlenme metabolizması hariç). Bu iki sayıyı kalori sayfama gireceğim.`;
  }
  function gemContext(kind, question) {
    const k = iso(today);
    const b = budgetInfo(k);
    const r = cal[k];
    const wo = todayWorkout();
    let head = `[Antrenman sitesi · ${longDate(k)}${kind === "food" ? " · " + askMeal : ""}${wo ? " · Antrenman: " + wo : ""}]`;
    if (kind === "food") {
      head += ` ${r ? `Bugün kayıtlı ${r.intake} kcal yedim, kalan ~${Math.max(0, b.target - r.intake)} kcal.` : `Günlük hedefim ~${b.target} kcal.`}`;
      const y = cal[shiftDay(k, -1)];
      if (y) head += ` Dün ${y.intake} kcal yedim, ${y.deficit >= 0 ? y.deficit + " kcal açıkla" : -y.deficit + " kcal fazlayla"} bitti.`;
    }
    return question ? `${head}\n\n${question}` : head + "\n\n";
  }

  // ---------- Sohbet kartı (iki tür için ortak) ----------
  function chatCardHTML(kind) {
    const K = KINDS[kind];
    const gem = modeOf(K.mode) === "gem";
    const t = activeThread(kind, false);
    const n = t ? t.msgs.filter((m) => m.r === "u").length : 0;
    const b = kind === "food" && profileOk() ? budgetInfo(iso(today)) : null;
    const gchat = profile.gemChats?.[kind] || "";
    return `<div class="card chat-card" id="chatCard-${kind}">
      <div class="chat-top">
        <h2>${K.title}</h2>
        <div class="chat-top-btns">
          <button class="btn sm-ghost" data-chat-hist="${kind}">${icon("clock")} Geçmiş</button>
          <button class="btn sm-ghost" data-chat-new="${kind}">${icon("pencil")} Yeni sohbet</button>
        </div>
      </div>
      ${histOpen[kind] ? `<div class="thread-list">${histHTML(kind)}</div>` : ""}
      <p class="muted small">${gem
        ? (kind === "food"
          ? "Sorunu yaz, <b>Gemini'de sor</b>'a bas: günün bilgisi ve sorun kopyalanır, Gemini açılır; yapıştır. Fotoğrafları Gemini'de ekle."
          : "Sorunu yaz, <b>Gemini'de sor</b>'a bas: sorun kopyalanır, Gemini açılır; yapıştır.")
        : (kind === "food"
          ? "Seçenekleri yaz ya da menünün, rafın, yemek uygulamasının ekran görüntüsünü ekle: en iyisini ve <b>ne kadar</b> yemen gerektiğini söyler."
          : "Her şeyi sorabilirsin: dizim ağrıyor ne yapayım, antrenmana gitmesem olur mu, ya da tamamen başka bir konu.")}
        ${!gem ? ` Tek sohbet, günlerce devam eder; mesajlar tarihli kaydedilir. Hafızayı sıfırlamak için <b>Yeni sohbet</b>.` : ""}
        ${b ? (b.eaten != null ? ` Bugün kayıtlı ${fmt(b.eaten)} kcal, kalan ~<b>${fmt(Math.max(0, b.target - b.eaten))}</b> kcal.` : ` Hedefin günde ~${fmt(b.target)} kcal.`) : ""}</p>
      ${!gem || n ? `<div class="chat" id="chatBox-${kind}">${chatHTML(kind)}</div>` : ""}
      ${kind === "food" ? `<div class="meal-pick">${MEALS.map((m) => `<button data-meal="${m}" class="${m === askMeal ? "active" : ""}">${m}</button>`).join("")}</div>` : ""}
      <textarea id="chatText-${kind}" class="chat-input" rows="3" placeholder="${kind === "food"
        ? (n && !gem ? "Devam et: peki pilavı hiç yemesem? / Şunu yedim, akşama ne kalır?" : "Örn: Akşam evde mercimek çorbası, karnıyarık, pilav, cacık var. Ne kadar yiyeyim?&#10;ya da: Burger King mi, dönerci mi, ızgara köfte mi?")
        : "Örn: Bugün dizim ağrıyor, antrenman yapmalı mıyım?"}"></textarea>
      ${!gem && pend[kind].length ? `<div class="ask-imgs">${pend[kind].map((im, i) => `<div><img src="${im.url}" alt=""><button data-rm-img="${kind}:${i}" aria-label="Kaldır">${icon("x")}</button></div>`).join("")}</div>` : ""}
      ${gem ? `
        <a class="btn primary block gem-go" data-gem-ask="${kind}" href="${esc(gemLink(kind))}" target="_blank" rel="noopener">${icon("sparkle")} Gemini'de sor</a>
        <details class="gem-chat-link" ${gchat ? "" : "open"}>
          <summary class="small">${gchat ? "✓ Hep aynı Gemini sohbeti açılıyor" : "Hep aynı Gemini sohbetinde devam et"}</summary>
          <p class="muted small">Gemini'de bu iş için kullandığın sohbeti aç, adres çubuğundaki bağlantıyı (<code>gemini.google.com/app/…</code>) yapıştır. Düğme hep o sohbeti açar. <b>Yeni sohbet</b> bu bağlantıyı siler.</p>
          <div class="btn-row">
            <input id="gemChatUrl-${kind}" type="url" class="pick-q" style="flex:1;margin:0;min-width:0" placeholder="https://gemini.google.com/app/..." value="${esc(gchat)}">
            <button class="btn" data-gem-chat-save="${kind}">Kaydet</button>
          </div>
        </details>` : `
        <div class="edit-actions">
          <button class="btn primary" data-chat-send="${kind}" ${gemKey() && !busy[kind] ? "" : "disabled"}>${icon("sparkle")} Gönder</button>
          <label class="btn" for="chatFile-${kind}">Fotoğraf ekle</label>
        </div>
        <input type="file" id="chatFile-${kind}" data-chat-file="${kind}" accept="image/*" multiple hidden>`}
      <div id="chatMsg-${kind}" class="small" style="margin-top:8px">${!gem && !gemKey() ? noKeyHint() : ""}</div>
      ${modeToggleHTML(K.mode)}
    </div>`;
  }
  const noKeyHint = () => `<span class="muted">Bunun için <button class="linkbtn" data-goto="settings">Ayarlar</button>'dan Gemini anahtarını gir ya da "Gem ile" moduna geç.</span>`;
  function rerenderChat(kind, scroll) {
    const card = $("#chatCard-" + kind);
    if (!card) return;
    const txt = $("#chatText-" + kind)?.value || "";
    card.outerHTML = chatCardHTML(kind);
    $("#chatText-" + kind).value = txt;
    if (scroll) $("#chatBox-" + kind)?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  const chatMsg = (kind, s, c = "") => { const m = $("#chatMsg-" + kind); if (m) { m.className = "small " + c; m.textContent = s; } };
  function renderChatView() {
    $("#view-chat").innerHTML = chatCardHTML("genel");
    const box = $("#chatBox-genel");
    if (box) box.scrollTop = box.scrollHeight;
  }

  // Sohbet olayları (Kalori ve Sohbet sekmeleri)
  document.addEventListener("click", async (ev) => {
    if (!ev.target.closest("main")) return;
    const zi = ev.target.closest("[data-zoom-img]");
    if (zi) {
      const lb = $("#lightbox");
      lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Kapat">${icon("x")}</button><img class="lb-img" src="${esc(zi.dataset.zoomImg)}" alt="">`;
      lb.hidden = false;
      return;
    }
    const ga = ev.target.closest("[data-gem-ask]");
    if (ga) {
      // Bağlantı kendi açılır (yeni sekme / Gemini uygulaması); o sırada bilgi panoya kopyalanır
      const kind = ga.dataset.gemAsk;
      const q = $("#chatText-" + kind)?.value.trim() || "";
      navigator.clipboard?.writeText(gemContext(kind, q)).catch(() => {});
      chatMsg(kind, (kind === "food" ? "Günün bilgisi kopyalandı" : "Kopyalandı") + ": Gemini'de mesaj kutusuna yapıştır" + (q ? " (sorun da içinde)." : ", sonra sorunu yaz."), "good");
      return;
    }
    const t = ev.target.closest("button");
    if (!t) return;
    if (t.dataset.meal) {
      askMeal = t.dataset.meal;
      t.parentElement.querySelectorAll("[data-meal]").forEach((b) => b.classList.toggle("active", b === t));
      return;
    }
    if (t.dataset.rmImg) { const [kind, i] = t.dataset.rmImg.split(":"); pend[kind].splice(+i, 1); rerenderChat(kind); return; }
    if (t.dataset.chatMore) { showAll[t.dataset.chatMore] = true; rerenderChat(t.dataset.chatMore); return; }
    if (t.dataset.chatHist) { const k = t.dataset.chatHist; histOpen[k] = !histOpen[k]; rerenderChat(k); return; }
    if (t.dataset.chatOpen) {
      const th = threads[t.dataset.chatOpen];
      if (!th) return;
      active[th.kind] = th.id; saveActive();
      histOpen[th.kind] = false; showAll[th.kind] = false;
      rerenderChat(th.kind, true);
      return;
    }
    if (t.dataset.chatNew) {
      const kind = t.dataset.chatNew;
      const gem = modeOf(KINDS[kind].mode) === "gem";
      const cur = activeThread(kind, false);
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.innerHTML = gem ? "Gemini bağlantısı silinsin mi? Tekrar bas" : "Hafıza sıfırlansın mı? Tekrar bas"; return; }
      if (gem) {
        profile = { ...profile, gemChats: { ...(profile.gemChats || {}), [kind]: "" } };
        saveProfile();
        rerenderChat(kind);
        chatMsg(kind, "Bağlantı silindi. Gemini'de yeni bir sohbet başlat, istersen onun bağlantısını buraya kaydet.", "good");
        return;
      }
      if (cur && !cur.msgs.length) { rerenderChat(kind); chatMsg(kind, "Zaten yeni bir sohbettesin.", "good"); return; }
      const nt = { id: `${kind}-${Date.now().toString(36)}`, kind, created: Date.now(), msgs: [] };
      threads[nt.id] = nt;
      active[kind] = nt.id; saveActive();
      saveThread(nt.id);
      showAll[kind] = false;
      rerenderChat(kind);
      chatMsg(kind, "Yeni sohbet başladı. Eski konuşma Geçmiş'te duruyor.", "good");
      return;
    }
    if (t.dataset.gemChatSave) {
      const kind = t.dataset.gemChatSave;
      const v = $("#gemChatUrl-" + kind).value.trim();
      if (v && !isGemURL(v)) { chatMsg(kind, "Bağlantı https://gemini.google.com/ ile başlamalı.", "bad"); return; }
      profile = { ...profile, gemChats: { ...(profile.gemChats || {}), [kind]: v } };
      saveProfile();
      rerenderChat(kind);
      chatMsg(kind, v ? "✓ Kaydedildi. Gemini'de sor artık hep bu sohbeti açar." : "Bağlantı silindi.", "good");
      return;
    }
    if (t.dataset.chatSend) {
      const kind = t.dataset.chatSend;
      const text = $("#chatText-" + kind).value.trim();
      if (!text && !pend[kind].length) { chatMsg(kind, "Bir şey yaz ya da fotoğraf ekle.", "bad"); return; }
      busy[kind] = true;
      $("#chatText-" + kind).value = "";
      rerenderChat(kind, true);
      try {
        await sendMsg(kind, text);
        busy[kind] = false;
        rerenderChat(kind, true);
      } catch (e) {
        busy[kind] = false;
        rerenderChat(kind);
        chatMsg(kind, "Cevap alınamadı: " + (e instanceof SyntaxError ? "Gemini'nin cevabı okunamadı, tekrar dene" : e.message) + ". Mesajın kaydedildi; tekrar sormak için yeniden gönder.", "bad");
      }
    }
  });
  document.addEventListener("change", async (ev) => {
    const kind = ev.target.dataset?.chatFile;
    if (!kind) return;
    const files = [...ev.target.files].slice(0, Math.max(0, 4 - pend[kind].length));
    try { for (const f of files) pend[kind].push(await shrink(f)); }
    catch (e) { chatMsg(kind, e.message, "bad"); }
    rerenderChat(kind);
  });

  function buildDay(text, data) {
    const foods = (data.foods || []).map((f) => ({ name: String(f.name || "?"), kcal: n0(f.kcal), protein: n0(f.protein) }));
    const acts = (data.activities || []).map((a) => ({ name: String(a.name || "?"), kcal: n0(a.kcal) }));
    const intake = foods.reduce((s, f) => s + f.kcal, 0);
    const base = baseBurn(profile);
    const burn = base + acts.reduce((s, a) => s + a.kcal, 0);
    return { text, foods, acts, intake, base, burn, protein: foods.reduce((s, f) => s + f.protein, 0), deficit: burn - intake, note: String(data.note || ""), u: Date.now() };
  }

  const copyPrompt = (text) => `${SYS.replace(/Sadece şu JSON'u döndür:[\s\S]*$/, "En sonda ayrı bir satırda TAM şu biçimde yaz (sayıları kalori sayfama gireceğim):\nTOPLAM ALINAN: ... kcal · EK YAKIM: ... kcal\n(EK YAKIM = sadece spor ve adımlar; dinlenme metabolizması hariç.)")}

Profil: ${profile.sex === "e" ? "Erkek" : "Kadın"}, ${profile.age} yaş, ${profile.height} cm, ${profile.weight} kg. Dinlenme + günlük temel yakımım yaklaşık ${fmt(baseBurn(profile))} kcal.

Gün sonu anlatımı:
${text || "(Bugün bu sohbette konuştuklarımıza göre hesapla.)"}`;

  function dayLabel(k) {
    const d = new Date(k + "T12:00:00");
    if (k === iso(today)) return "Bugün";
    const y = new Date(today); y.setDate(today.getDate() - 1);
    if (k === iso(y)) return "Dün";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });
  }
  const longDate = (k) => new Date(k + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
  const shiftDay = (k, n) => { const d = new Date(k + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };

  function resultHTML(r) {
    const def = r.deficit;
    const cls = def >= 0 ? "good" : "bad";
    return `<div class="card cal-result">
      <div class="cal-big ${cls}"><span>${def >= 0 ? "Kalori açığı" : "Kalori fazlası"}</span><b>${fmt(Math.abs(def))}</b><small>kcal</small></div>
      <div class="cal-sum">
        <div><span>Alınan</span><b>${fmt(r.intake)}</b></div>
        <div><span>Yakılan</span><b>${fmt(r.burn)}</b></div>
        <div><span>Protein</span><b>${r.manual ? "–" : fmt(r.protein) + " g"}</b></div>
      </div>
      ${r.note ? `<p class="cal-note">${icon("sparkle")} ${esc(r.note)}</p>` : ""}
      <h3 class="cal-h">Yediklerin</h3>
      ${r.foods.map((f) => `<div class="cal-line"><span>${esc(f.name)}</span><b>${fmt(f.kcal)}</b></div>`).join("") || `<p class="muted small">Yemek yazılmamış.</p>`}
      <h3 class="cal-h">Yaktıkların</h3>
      <div class="cal-line"><span>Vücudun günlük temel yakımı <small class="muted">(nefes, sindirim, oturma)</small></span><b>${fmt(r.base)}</b></div>
      ${r.acts.map((a) => `<div class="cal-line"><span>${esc(a.name)}</span><b>${fmt(a.kcal)}</b></div>`).join("")}
      <p class="muted small" style="margin:12px 0 0">Tahmindir, ±%15 sapabilir. Eğilimi takip et: haftalık ~7.700 kcal açık ≈ 1 kg yağ.</p>
    </div>`;
  }

  function historyHTML() {
    const chatDays = [...new Set(Object.values(threads).flatMap((t) => t.msgs).filter((m) => m.r === "u").map(msgDay))];
    const keys = [...new Set([...Object.keys(cal), ...chatDays])].sort().reverse();
    const calKeys = keys.filter((k) => cal[k]);
    if (!keys.length) return `<div class="card"><h2>Günlük kayıt</h2><p class="muted small">Hesapla'ya bastığın ve sohbet ettiğin her gün burada tarihiyle birikir: hangi gün kaç kalori açıkla bitti, o gün neler konuştun.</p></div>`;
    const sum = (ks) => ks.reduce((s, k) => s + cal[k].deficit, 0);
    const kg = (x) => (Math.abs(x) / 7700).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    const totLine = (label, ks) => {
      if (!ks.length) return "";
      const t = sum(ks);
      return `<div><span>${label} <small class="muted">(${ks.length} gün)</small></span><b class="${t >= 0 ? "good" : "bad"}">${t >= 0 ? "−" : "+"}${fmt(Math.abs(t))} kcal</b><small class="muted">≈ ${kg(t)} kg ${t >= 0 ? "yağ" : "fazla"}</small></div>`;
    };
    const ago = (n) => shiftDay(iso(today), -n);
    const monthKey = iso(today).slice(0, 7);
    const days14 = Array.from({ length: 14 }, (_, i) => ago(13 - i));
    const max = Math.max(500, ...days14.filter((k) => cal[k]).map((k) => Math.abs(cal[k].deficit)));
    const bars = days14.map((k) => {
      const r = cal[k];
      const d = new Date(k + "T12:00:00");
      const h = r ? Math.max(4, Math.round((Math.abs(r.deficit) / max) * 100)) : 0;
      return `<button class="bar ${k === calDate ? "active" : ""}" data-cal-day="${k}" title="${esc(dayLabel(k))}${r ? ": " + (r.deficit >= 0 ? "−" : "+") + fmt(Math.abs(r.deficit)) + " kcal" : ""}">
        <span class="bar-up">${r && r.deficit >= 0 ? `<i style="height:${h}%"></i>` : ""}</span>
        <span class="bar-down">${r && r.deficit < 0 ? `<i style="height:${Math.min(100, h * 3)}%"></i>` : ""}</span>
        <small>${r ? "" : "·"}${d.getDate()}</small>
      </button>`;
    }).join("");
    let lastMonth = "";
    const rows = keys.map((k) => {
      const r = cal[k];
      const n = msgsOn(k).length;
      const mon = new Date(k + "T12:00:00").toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
      const head = mon !== lastMonth ? `<div class="cal-month">${esc(mon)}</div>` : "";
      lastMonth = mon;
      return `${head}<button class="cal-hist ${k === calDate ? "active" : ""}" data-cal-day="${k}">
        <span>${esc(longDate(k))}</span>
        <span class="muted small">${r ? `${fmt(r.intake)} alınan · ${fmt(r.burn)} yakılan` : "gün sonu kaydı yok"}${n ? ` · ${n} sohbet mesajı` : ""}</span>
        ${r ? `<b class="${r.deficit >= 0 ? "good" : "bad"}">${r.deficit >= 0 ? "−" : "+"}${fmt(Math.abs(r.deficit))}<small>${r.deficit >= 0 ? "açık" : "fazla"}</small></b>` : `<b class="muted">–</b>`}
      </button>`;
    }).join("");
    return `<div class="card">
      <h2>Günlük kayıt</h2>
      <div class="cal-tot">
        ${totLine("Son 7 gün", calKeys.filter((k) => k >= ago(6)))}
        ${totLine("Bu ay", calKeys.filter((k) => k.startsWith(monthKey)))}
        ${totLine("Toplam", calKeys)}
      </div>
      <div class="chart" aria-label="Son 14 gün kalori açığı">${bars}</div>
      <div class="chart-leg muted small"><span><i class="good-dot"></i> açık</span><span><i class="bad-dot"></i> fazla</span><span>· kayıt yok</span></div>
      ${rows}
      <button class="btn block" id="calExport" style="margin-top:12px">Kayıtları yedekle (dosya indir)</button>
    </div>`;
  }

  function dayCardHTML() {
    const day = cal[calDate];
    const gem = modeOf("day") === "gem";
    const ph = "Örn: 11.000 adım attım. Sabah 25 dk eğimli yürüyüş (15 eğim 5 hız), akşam göğüs antrenmanı 50 dk + 15 dk yürüyüş.\nKahvaltı: 3 yumurta, 2 dilim peynir, 5 zeytin, 1 dilim ekmek.\nÖğle: tavuk döner dürüm, ayran.\nAkşam: 1 tabak kuru fasulye, yarım tabak pilav, salata.\nAra: 1 muz, 1 avuç fındık, 2 çay şekersiz.";
    return `<h2>${calDate === iso(today) ? "Bugün" : esc(dayLabel(calDate))} nasıl geçti?</h2>
      <p class="muted small">${gem
        ? "Gününü yaz (Gem'de konuştuysan boş bırakabilirsin), <b>Gem'de hesapla</b>'ya bas, Gemini'de yapıştır. Gem'in en sonda yazdığı iki sayıyı aşağıya gir, <b>Kaydet</b>."
        : "Gün sonunda Gemini'ye anlattığın gibi yaz: adım, spor, yediğin içtiğin her şey. Ne kadar detaylı (miktar, porsiyon) yazarsan o kadar doğru çıkar."}</p>
      <textarea id="calText" rows="${gem ? 5 : 8}" placeholder="${esc(ph)}">${esc(day?.text || "")}</textarea>
      ${gem ? `
        <a class="btn primary block gem-go" id="calGem" href="${esc(gemLink("food"))}" target="_blank" rel="noopener">${icon("sparkle")} Gem'de hesapla</a>
        <div class="prof-grid" style="margin-top:12px">
          <label>Alınan (kcal)<input id="mIntake" type="number" inputmode="numeric" value="${day ? esc(day.intake) : ""}" placeholder="TOPLAM ALINAN"></label>
          <label>Spor + adım (kcal)<input id="mExtra" type="number" inputmode="numeric" value="${day ? esc(day.burn - day.base) : ""}" placeholder="EK YAKIM"></label>
        </div>
        <div class="edit-actions">
          <button class="btn primary" id="calManual">Kaydet</button>
          ${day ? `<button class="btn" id="calDel">${icon("trash")} Kaydı sil</button>` : ""}
        </div>` : `
        <div class="edit-actions">
          <button class="btn primary" id="calGo" ${gemKey() ? "" : "disabled"}>${icon("sparkle")} Hesapla</button>
          ${day ? `<button class="btn" id="calDel">${icon("trash")} Gün sonu kaydını sil</button>` : ""}
        </div>`}
      <div id="calMsg" class="small" style="margin-top:8px">${!gem && !gemKey() ? noKeyHint() : ""}</div>
      ${modeToggleHTML("day")}`;
  }

  function renderCal() {
    const sec = $("#view-cal");
    const p = profile;
    const day = cal[calDate];
    const isToday = calDate === iso(today);
    const _ph = "Örn: 11.000 adım attım. Sabah 25 dk eğimli yürüyüş (15 eğim 5 hız), akşam göğüs antrenmanı 50 dk + 15 dk yürüyüş.\nKahvaltı: 3 yumurta, 2 dilim peynir, 5 zeytin, 1 dilim ekmek.\nÖğle: tavuk döner dürüm, ayran.\nAkşam: 1 tabak kuru fasulye, yarım tabak pilav, salata.\nAra: 1 muz, 1 avuç fındık, 2 çay şekersiz.";
    sec.innerHTML = `
      ${!profileOk() || $("#view-cal").dataset.editProfile ? `
      <div class="card">
        <h2>Bilgilerin</h2>
        <p class="muted small">Bir kere gir, kaydedilir. Kilon değişince güncelle.</p>
        <div class="prof-grid">
          <label>Cinsiyet<select id="pSex"><option value="">Seç</option><option value="e" ${p.sex === "e" ? "selected" : ""}>Erkek</option><option value="k" ${p.sex === "k" ? "selected" : ""}>Kadın</option></select></label>
          <label>Yaş<input id="pAge" type="number" inputmode="numeric" value="${esc(p.age || "")}"></label>
          <label>Boy (cm)<input id="pHeight" type="number" inputmode="numeric" value="${esc(p.height || "")}"></label>
          <label>Kilo (kg)<input id="pWeight" type="number" inputmode="decimal" step="0.1" value="${esc(p.weight || "")}"></label>
          <label class="span2">Günlük kalori açığı hedefi<select id="pGoal">${[[300, "300 kcal · yavaş (~0,3 kg/hafta)"], [500, "500 kcal · normal (~0,5 kg/hafta)"], [750, "750 kcal · hızlı (~0,7 kg/hafta)"]].map(([v, t]) => `<option value="${v}" ${(+p.goal || 500) === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        </div>
        <button class="btn primary block" id="pSave" style="margin-top:12px">Kaydet</button>
        <div id="pMsg" class="small bad" style="margin-top:6px"></div>
      </div>` : `
      <div class="card prof-mini">
        <div><b>${p.sex === "e" ? "Erkek" : "Kadın"} · ${esc(p.age)} yaş · ${esc(p.height)} cm · ${esc(p.weight)} kg</b>
        <div class="muted small">Hiç hareket etmesen günde ~${fmt(baseBurn(p))} kcal yakarsın · hedef: günde ${fmt(+p.goal || 500)} kcal açık</div></div>
        <button class="linkbtn" id="pEdit">Değiştir</button>
      </div>`}

      ${profileOk() ? `
      <div class="day-nav">
        <button class="icon-btn" data-day-shift="-1" aria-label="Önceki gün">${icon("left")}</button>
        <label class="day-nav-mid"><b>${esc(dayLabel(calDate))}</b><span class="muted small">${esc(longDate(calDate))}</span>
          <input type="date" id="calDate" value="${calDate}" max="${iso(today)}"></label>
        <button class="icon-btn" data-day-shift="1" aria-label="Sonraki gün" ${isToday ? "disabled" : ""}>${icon("right")}</button>
      </div>
      <div id="syncNote" class="sync-note small"></div>
      ${chatCardHTML("food")}
      <div class="card" id="dayCard">${dayCardHTML()}</div>
      <div id="calResult">${day ? resultHTML(day) : ""}</div>
      ${historyHTML()}` : ""}`;
    renderSync();
  }

  let modelList = null;
  async function fillModels() {
    const sel = $("#gemModel");
    if (!sel || !gemKey()) return;
    try {
      if (!modelList) {
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": gemKey() } });
        const j = await r.json();
        modelList = (j.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /^models\/gemini-/.test(m.name) && !/(image|tts|audio|embedding|live|thinking-exp|robotics|computer)/.test(m.name))
          .map((m) => ({ id: m.name.replace("models/", ""), label: m.displayName || m.name }));
      }
      const cur = localStorage.getItem(GEM_MODEL_KEY) || "";
      const opts = [{ id: "", label: "Otomatik (hızlı Flash, önerilen)" }, ...modelList];
      if (cur && !modelList.some((m) => m.id === cur)) opts.push({ id: cur, label: cur });
      sel.innerHTML = opts.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? "selected" : ""}>${esc(m.label)}${m.id ? ` (${esc(m.id)})` : ""}</option>`).join("");
      sel.disabled = false;
    } catch { sel.innerHTML = `<option>Model listesi alınamadı</option>`; }
  }

  function gemSetupHTML() {
    const has = isGemURL(profile.gemUrl);
    return `<h2>Pro hesabınla Gem</h2>
      <p class="muted small">"Gem ile (Pro)" modu bununla çalışır: düğmeler o günün bilgisini kopyalayıp Gemini'yi açar, Pro hesabınla yazarsın, sohbetler Gemini'nin geçmişinde kalır. Bir kere kendi Gem'ini kur:</p>
      <ol class="rules small">
        <li>Aşağıdaki <b>Talimatı kopyala</b>'ya bas.</li>
        <li><a href="https://gemini.google.com/gems/create" target="_blank" rel="noopener">Gem oluştur</a> sayfasını aç. Ad: "Antrenman Asistanı". Talimatlar kutusuna yapıştır, <b>Kaydet</b>.</li>
        <li>Gem'i aç, adres çubuğundaki bağlantıyı (<code>gemini.google.com/gem/…</code>) kopyala, aşağıya yapıştır.</li>
      </ol>
      <div class="btn-row" style="margin-bottom:8px"><button class="btn" id="gemInstr">Talimatı kopyala</button></div>
      <div class="btn-row">
        <input id="gemUrl" type="url" autocomplete="off" placeholder="https://gemini.google.com/gem/..." class="pick-q" style="flex:1;margin:0;min-width:0" value="${esc(profile.gemUrl || "")}">
        <button class="btn primary" id="gemUrlSave">Kaydet</button>
      </div>
      <div id="gemSetupMsg" class="small ${has ? "good" : "muted"}" style="margin-top:6px">${has ? "✓ Gem bağlı. Kilon ya da hedefin değişirse talimatı yeniden kopyalayıp Gem'de güncelle." : "Gem bağlanmadıysa düğmeler normal Gemini'yi açar."}</div>`;
  }

  function gemCardHTML() {
    return gemKey() ? `
      <h2>Gemini API anahtarı</h2>
      <p class="small"><span class="good">● Bağlı.</span> Yazdıkların, gönderdiğin görseller ve profil bilgin (yaş, boy, kilo) cevap için Google Gemini'ye gönderilir.</p>
      <label class="model-pick small muted">Model
        <select id="gemModel" disabled><option>Yükleniyor…</option></select></label>
      <p class="muted small" style="margin:6px 0 10px">Flash hızlı ve ücretsiz kotası geniş. Pro daha dikkatli düşünür (özellikle fotoğraflarda) ama daha yavaş ve ücretsiz kotası düşük; Google AI Pro kredin varsa onu seçebilirsin.</p>
      <button class="btn" id="gemOff">Anahtarı kaldır (tüm cihazlardan)</button>` : `
      <h2>Gemini API anahtarı (ücretsiz)</h2>
      <p class="muted small">"Sitede (API)" modu bununla çalışır: sohbetler sitede kaydedilir, hesaplar grafiğe girer.</p>
      <ol class="rules small">
        <li><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Buraya tıkla</a>, Google hesabınla giriş yap.</li>
        <li><b>Create API key</b>'e bas, çıkan <code>AIza…</code> ile başlayan anahtarı kopyala.</li>
        <li>Aşağıya yapıştır, <b>Bağlan</b>'a bas. Anahtar senin sunucunda saklanır: bir kere girmen yeter, telefonda ve bilgisayarda çalışır.</li>
      </ol>
      <div class="btn-row">
        <input id="gemToken" type="password" autocomplete="off" placeholder="AIza..." class="pick-q" style="flex:1;margin:0;min-width:0">
        <button class="btn primary" id="gemConnect">Bağlan</button>
      </div>
      <div id="gemMsg" class="small bad" style="margin-top:6px"></div>`;
  }

  const calMsg = (t, cls = "") => { const m = $("#calMsg"); if (m) { m.className = "small " + cls; m.textContent = t; } };
  const errText = (e) => (e instanceof SyntaxError ? "Gemini'nin cevabı okunamadı, tekrar dene" : e.message);
  $("#view-cal").addEventListener("click", async (ev) => {
    if (ev.target.closest("#calGem")) {
      navigator.clipboard?.writeText(copyPrompt($("#calText").value.trim())).catch(() => {});
      calMsg("Kopyalandı. Gemini'de yapıştır; en sondaki TOPLAM ALINAN ve EK YAKIM sayılarını aşağıya gir, Kaydet'e bas.", "good");
      return;
    }
    const t = ev.target.closest("button");
    if (!t) return;
    const sec = $("#view-cal");
    if (t.id === "pSave") {
      const np = { sex: $("#pSex").value, age: +$("#pAge").value, height: +$("#pHeight").value, weight: +String($("#pWeight").value).replace(",", "."), goal: +$("#pGoal").value || 500, gemUrl: profile.gemUrl || "" };
      if (!np.sex || !(np.age > 10 && np.age < 100) || !(np.height > 120 && np.height < 230) || !(np.weight > 30 && np.weight < 300)) { $("#pMsg").textContent = "Tüm alanları doğru doldur."; return; }
      profile = np;
      saveProfile();
      delete sec.dataset.editProfile;
      renderCal();
      return;
    }
    if (t.id === "pEdit") { sec.dataset.editProfile = "1"; renderCal(); return; }
    if (t.dataset.dayShift) {
      const nk = shiftDay(calDate, +t.dataset.dayShift);
      if (nk > iso(today)) return;
      calDate = nk; renderCal();
      return;
    }
    if (t.id === "calGo") {
      const text = $("#calText").value.trim();
      if (text.length < 10) { calMsg("Önce gününü biraz anlat.", "bad"); return; }
      t.disabled = true;
      calMsg("Gemini hesaplıyor…");
      try {
        const k = calDate;
        const data = await askGemini(text);
        cal[k] = buildDay(text, data);
        saveCalDay(k);
        renderCal();
        $("#calResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        calMsg("Hesaplanamadı: " + errText(e), "bad");
        t.disabled = false;
      }
      return;
    }
    if (t.id === "calManual") {
      const intake = n0($("#mIntake").value), extra = n0($("#mExtra").value);
      if (!(intake > 0)) { calMsg("Alınan kaloriyi gir.", "bad"); return; }
      const base = baseBurn(profile);
      cal[calDate] = { text: $("#calText").value.trim(), foods: [{ name: "Gem'in hesabı (toplam)", kcal: intake, protein: 0 }], acts: extra ? [{ name: "Spor + adım (Gem'in hesabı)", kcal: extra }] : [], intake, base, burn: base + extra, protein: 0, deficit: base + extra - intake, note: "", manual: 1, u: Date.now() };
      saveCalDay(calDate);
      renderCal();
      $("#calResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (t.id === "calDel") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Emin misin? Tekrar bas"; return; }
      delete cal[calDate];
      saveCalDay(calDate);
      renderCal();
      return;
    }
    if (t.id === "calExport") {
      const lines = ["Tarih;Alınan kcal;Yakılan kcal;Açık kcal;Protein g;Yazılan"];
      Object.keys(cal).sort().forEach((k) => { const r = cal[k]; lines.push([k, r.intake, r.burn, r.deficit, r.protein, '"' + String(r.text || "").replace(/"/g, '""') + '"'].join(";")); });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
      a.download = `kalori-kayit-${iso(today)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    if (t.dataset.calDay) { calDate = t.dataset.calDay; renderCal(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  });
  $("#view-cal").addEventListener("change", async (ev) => {
    if (ev.target.id === "calDate" && ev.target.value) { calDate = ev.target.value > iso(today) ? iso(today) : ev.target.value; renderCal(); }
  });


  // ---------- Ayarlar ----------
  function renderSettings() {
    const sec = $("#view-settings");
    sec.innerHTML = `
      <div class="card" id="gemCard">${gemCardHTML()}</div>
      <div class="card" id="gemSetupCard">${gemSetupHTML()}</div>
      <div class="card" id="ghCard"></div>
      <p class="muted small credit">Profil, kayıtlar, sohbetler, Gemini ve GitHub anahtarları, off günü ve seçimlerin sunucuda saklanır; telefonda ve bilgisayarda aynıdır.</p>
      ${$("#rulesTpl").innerHTML}`;
    renderGh();
    fillModels();
  }
  $("#view-settings").addEventListener("click", async (ev) => {
    const t = ev.target.closest("button");
    if (!t) return;
    const msg = (s, c = "") => { const m = $("#ghMsg"); if (m) { m.className = "small " + c; m.textContent = s; } };
    const calMsg = (s, c = "") => { const m = $("#gemMsg"); if (m) { m.className = "small " + c; m.textContent = s; } };
    if (t.id === "ghConnect") {
      const v = $("#ghToken").value.trim();
      if (!v) return;
      localStorage.setItem(TOKEN_KEY, v);
      t.disabled = true; t.textContent = "Kontrol…";
      gh(`https://api.github.com/repos/${REPO}`).then((r) => r.json()).then((j) => {
        if (!j.permissions?.push) throw new Error("Anahtarın bu depoya yazma izni yok (Contents: Read and write seçili mi?)");
        shareSetting("ghToken");
        renderGh();
        msg("✓ GitHub'a bağlandı. Düzenle'de Kaydet'e basınca program GitHub'a yazılır.", "good");
      }).catch((e) => {
        localStorage.removeItem(TOKEN_KEY);
        renderGh();
        $("#ghMsg").textContent = "Bağlanamadı: " + e.message;
      });
      return;
    }
    if (t.id === "ghOff") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Emin misin? Tekrar bas (program silinmez)"; return; }
      localStorage.removeItem(TOKEN_KEY);
      shareSetting("ghToken");
      renderGh();
      return;
    }
    if (t.id === "gemConnect") {
      const v = $("#gemToken").value.trim();
      if (!v) return;
      t.disabled = true; t.textContent = "Kontrol…";
      try {
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": v } });
        if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? "Anahtar geçersiz" : "Google hatası " + r.status);
        localStorage.setItem(GEM_KEY, v);
        shareSetting("gemKey");
        modelList = null;
        renderSettings();
        calMsg("✓ Gemini'ye bağlandı.", "good");
      } catch (e) {
        $("#gemMsg").textContent = "Bağlanamadı: " + e.message;
        t.disabled = false; t.textContent = "Bağlan";
      }
      return;
    }
    if (t.id === "gemInstr") {
      const gm = $("#gemSetupMsg");
      navigator.clipboard?.writeText(gemInstructions()).then(
        () => { gm.className = "small good"; gm.textContent = "✓ Talimat kopyalandı. Gem oluştur sayfasında Talimatlar kutusuna yapıştır."; },
        () => { gm.className = "small bad"; gm.textContent = "Kopyalanamadı."; });
      return;
    }
    if (t.id === "gemUrlSave") {
      const v = $("#gemUrl").value.trim();
      const gm = $("#gemSetupMsg");
      if (v && !isGemURL(v)) { gm.className = "small bad"; gm.textContent = "Bağlantı https://gemini.google.com/ ile başlamalı."; return; }
      profile = { ...profile, gemUrl: v };
      saveProfile();
      renderSettings();
      $("#gemSetupCard")?.scrollIntoView({ block: "start" });
      return;
    }
    if (t.id === "gemOff") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Emin misin? Tekrar bas (kayıtlar silinmez)"; return; }
      localStorage.removeItem(GEM_KEY);
      shareSetting("gemKey");
      renderSettings();
    }
  });
  $("#view-settings").addEventListener("change", (ev) => {
    if (ev.target.id === "gemModel") {
      if (ev.target.value) localStorage.setItem(GEM_MODEL_KEY, ev.target.value); else localStorage.removeItem(GEM_MODEL_KEY);
      shareSetting("model");
    }
  });

  // Mod seçici (Sitede / Gem ile) ve "Ayarlar'a git" bağlantıları
  document.addEventListener("click", (ev) => {
    const go = ev.target.closest("[data-goto]");
    if (go) { showView(go.dataset.goto); renderAll(); window.scrollTo({ top: 0 }); return; }
    const mb = ev.target.closest("[data-mode-for]");
    if (!mb) return;
    const k = mb.dataset.modeFor;
    modes[k] = mb.dataset.mode;
    localStorage.setItem(MODE_KEY, JSON.stringify(modes));
    shareSetting("modes");
    if (k === "edit") { const txt = $("#aiEdit")?.value || ""; $("#aiCard").innerHTML = aiCardHTML(txt); }
    if (k === "ask") rerenderChat("food");
    if (k === "genel") rerenderChat("genel");
    if (k === "day") { const txt = $("#calText")?.value || ""; $("#dayCard").innerHTML = dayCardHTML(); $("#calText").value = txt; }
  });

  // ---------- Views ----------
  const VIEWS = { plan: "Antrenman", cal: "Kalori", chat: "Sohbet", edit: "Programı düzenle", settings: "Ayarlar" };
  function showView(v) {
    view = v;
    document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    Object.keys(VIEWS).forEach((k) => ($("#view-" + k).hidden = k !== v));
    document.body.dataset.view = v;
    $("#pageTitle").textContent = VIEWS[v];
  }
  document.querySelector(".tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (!b || b.dataset.view === view) return;
    showView(b.dataset.view);
    renderAll();
    window.scrollTo({ top: 0 });
  });

  function renderAll() {
    renderTabs();
    if (view === "plan") renderPlan();
    if (view === "edit") renderEdit();
    if (view === "cal") renderCal();
    if (view === "settings") renderSettings();
    if (view === "chat") renderChatView();
  }
  $("#todayLabel").textContent = "Bugün, " + today.toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
  showView("plan");
  renderAll();
  loadRemote();
  syncLoad();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadRemote(); resync(); } });
  window.addEventListener("focus", resync);
})();
