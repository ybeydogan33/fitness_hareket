(() => {
  const STORE_KEY = "fitness-log-v1";     // haftalık off günü seçimleri ("w:<pazartesi>")
  const PROG_KEY = "fitness-program-v1";  // { text, imgs, savedAt }: GitHub'daki programın bu cihazdaki kopyası
  const TOKEN_KEY = "fitness-gh-write";   // GitHub anahtarı (sadece programı kaydetmek için)
  const RAW = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/";
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lc = (s) => String(s).toLocaleLowerCase("tr-TR");
  // İngilizce hareket adları: Türkçe kuralla "Incline" → "ıncline" olup eşleşmiyordu
  const enKey = (s) => String(s).trim().toLowerCase();
  const byName = (map, en) => map[enKey(en)] || map[lc(en.trim())]; // eski kayıtlarda Türkçe küçültülmüş adlar olabilir

  // ---------- Storage ----------
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  let log = readJSON(STORE_KEY) || {};
  const save = () => { localStorage.setItem(STORE_KEY, JSON.stringify(log)); shareSetting("log"); };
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
    return enKey(s).replace(/[()]/g, " ").split(/[^a-z0-9-]+|-/).flatMap((w) => (SYN[w] || w).split(" "))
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
    const k = enKey(en), own = byName(overrides, en);
    if (own) return own;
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
    const k = enKey(en);
    const own = stored.targets || {};
    if (byName(own, en)) return byName(own, en);
    if (TARGETS[k]) return TARGETS[k];
    const parts = k.split("/").map((x) => x.trim());
    for (const part of parts) if (own[part] || TARGETS[part]) return own[part] || TARGETS[part];
    const p = parseMus(musclesFor(en, null)).p;
    if (p.length) return musTarget(p);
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
    const local = ["localhost", "127.0.0.1"].includes(location.hostname); // localde yerel program.json okunur
    if (!local) try { // API: anında güncel (GitHub Pages ~1 dk gecikmeli)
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
  function chosenOff(k = weekKey()) {
    if (log[k]) return log[k].d;
    const prev = Object.keys(log).filter((x) => x.startsWith("w:") && x < k).sort().pop();
    return prev ? log[prev].d : null;
  }
  // O haftanın dinlenme günleri (k: "w:<pazartesi>")
  function restDays(k) {
    const c = chosenOff(k), rests = baseRests();
    const set = new Set(rests);
    if (c != null && PROGRAM.week[c] && rests.length) { set.delete(rests[0]); set.add(c); }
    return set;
  }
  // "Yapmadım" denen antrenman sıradaki antrenman gününe kayar, arkasındakiler de birer gün ileri gider (sonraki haftalarda da sürer).
  // Bu kuraldan önceki işaretler ve gün sırası değişmeden önceki işaretler (log.r) kaydırmaz.
  const SHIFT_FROM = "2026-12-28";
  const shiftFrom = () => (log.r?.d > SHIFT_FROM ? log.r.d : SHIFT_FROM);
  function shiftDays() {
    return Object.keys(log).filter((x) => x.startsWith("s:")).map((x) => x.slice(2)).filter((k) => {
      if (k < shiftFrom()) return false;
      const d = new Date(k + "T12:00:00"), i = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - i);
      return !restDays("w:" + iso(d)).has(i);
    });
  }
  function weekPlan() {
    const seq = PROGRAM.week.filter(Boolean), n = seq.length;
    const rest = restDays(weekKey()), missed = shiftDays();
    let slot = 0;
    return PROGRAM.week.map((_, i) => {
      if (rest.has(i) || !n) return REST;
      const k = iso(dateFor(i)), shift = missed.filter((x) => x < k).length;
      return seq[(((slot++ - shift) % n) + n) % n];
    });
  }
  const movableOff = () => {
    const wp = weekPlan();
    const c = chosenOff();
    return c != null && wp[c] === REST ? c : baseRests()[0];
  };

  // ---------- Antrenman yapılmayan günler ----------
  // log["s:<tarih>"]: programda antrenman vardı ama yapılmadı. Sonraki günler kayar (weekPlan); o güne ağırlık eklenemez, yürüyüş ve adım eklenebilir.
  const skipKey = (k) => "s:" + k;
  const isSkipped = (k) => !!log[skipKey(k)] && !!workoutOn(k);
  const skipBtn = (k, on, cls, html) => `<button class="${cls}" data-skip="${k}" data-on="${on ? 1 : 0}">${html}</button>`;
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-skip]");
    if (!b) return;
    const k = b.dataset.skip, on = b.dataset.on === "1";
    const list = entriesOf(k);
    const rest = list.filter((e) => e.q !== "workout");
    if (on && rest.length < list.length) {
      if (!b.dataset.confirm) { b.dataset.confirm = "1"; b.textContent = "Eklediğin antrenman silinsin mi? Tekrar bas"; return; }
      if (rest.length) cal[k] = dayFromEntries(rest, cal[k]); else delete cal[k];
      saveCalDay(k);
    }
    if (on) log[skipKey(k)] = { u: Date.now() }; else delete log[skipKey(k)];
    save();
    const y = window.scrollY; renderAll(); window.scrollTo(0, y);
  });

  // ---------- State ----------
  let selected = todayIdx;
  let view = "plan";

  // ---------- İkonlar ----------
  const ICONS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    device: '<rect x="2" y="4" width="14" height="11" rx="2"/><path d="M6 19h6M9 15v4"/><rect x="17" y="9" width="5" height="11" rx="1.5"/>',
    dumbbell: '<path d="M17.6 12.8a2 2 0 1 0 2.8-2.9l-1.7-1.7a2 2 0 0 0 2.8-2.9l-2.8-2.8a2 2 0 0 0-2.9 2.8l-1.7-1.7a2 2 0 1 0-2.9 2.8z"/><path d="m2.5 21.5 1.4-1.4M20.1 3.9l1.4-1.4"/><path d="M5.3 21.5a2 2 0 1 0 2.9-2.8l1.7 1.7a2 2 0 1 0 2.9-2.8l-6.4-6.4a2 2 0 1 0-2.8 2.9l1.7 1.7a2 2 0 0 0-2.8 2.9z"/><path d="m9.6 14.4 4.8-4.8"/>',
    walk: '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4M4 13h4"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    swap: '<path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    plate: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/>',
    send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  };
  const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));

  // Açılır bölüm: açık mı kapalı mı, ekran yenilense de hatırlanır
  const foldOpen = new Set();
  const fold = (id, title, body) => `<details class="fold" data-fold="${id}" ${foldOpen.has(id) ? "open" : ""}><summary>${title}</summary>${body}</details>`;
  document.addEventListener("toggle", (e) => { const id = e.target.dataset?.fold; if (id) e.target.open ? foldOpen.add(id) : foldOpen.delete(id); }, true);

  // ---------- Gün şeridi + off günü ----------
  const weekText = () => (weekOffset === 0 ? "Bu hafta" : weekOffset === -1 ? "Geçen hafta" : weekOffset === 1 ? "Gelecek hafta" : `${weekOffset > 0 ? "+" : ""}${weekOffset} hafta`);
  function renderTabs() {
    const wp = weekPlan(), chgTitles = new Set(changes().map((c) => c.title));
    $('.tabbar [data-view="plan"]').classList.toggle("has-chg", chgTitles.size > 0);
    $("#dayTabs").innerHTML = DAY_SHORT.map((s, i) => {
      const p = wp[i];
      const skipped = isSkipped(iso(dateFor(i)));
      const cls = ["day", skipped && "skipped", i === selected && "active", i === todayIdx && weekOffset === 0 && "today", p.rest && "rest", !p.rest && chgTitles.has(p.title) && "has-chg"].filter(Boolean).join(" ");
      return `<button class="${cls}" data-i="${i}" aria-label="${DAY_NAMES[i]}">
        <span class="d-name">${s}</span>
        <span class="d-num">${dateFor(i).getDate()}</span>
        <span class="d-tag">${p.rest ? "Off" : skipped ? "Yok" : esc(p.tag)}</span>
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
    // Seçili günde antrenman varsa (gelecek günler hariç): yapmadım işareti
    const k = iso(dateFor(selected));
    if (!wp[selected].rest && k <= iso(today)) {
      const on = isSkipped(k);
      $("#offBar").innerHTML += `<button class="chip skip-chip ${on ? "on" : ""}" data-skip="${k}" data-on="${on ? 0 : 1}" aria-pressed="${on}" aria-label="${DAY_NAMES[selected]}: antrenman yapmadım">${icon("x")} Yapmadım</button>`;
    }
    // Başka gün ya da hafta açıkken
    if (weekOffset !== 0 || selected !== todayIdx) $("#offBar").innerHTML += `<button class="chip today-chip" data-plan-today>${icon("calendar")} Bugüne dön</button>`;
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
  // Gün şeridini sola/sağa kaydırınca sonraki/önceki haftaya geç
  let dsw = null;
  $("#dayTabs").addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    dsw = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  $("#dayTabs").addEventListener("touchend", (e) => {
    if (!dsw) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - dsw.x, dy = t.clientY - dsw.y;
    dsw = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    weekOffset += dx < 0 ? 1 : -1;
    renderAll();
    const el = $("#dayTabs");
    el.classList.remove("swipe-next", "swipe-prev");
    void el.offsetWidth;
    el.classList.add(dx < 0 ? "swipe-next" : "swipe-prev");
  }, { passive: true });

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
  $("#offBar").addEventListener("click", (e) => {
    if (e.target.closest("[data-off-open]")) openSheet();
    if (e.target.closest("[data-plan-today]")) { weekOffset = 0; selected = todayIdx; renderAll(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  });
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
  function animHTML(id, alt, big = false) {
    if (!id) return `<div class="anim noimg"><span>Görsel bulunamadı<br><small>Düzenle sekmesinden seçebilirsin</small></span></div>`;
    const l = big ? "" : ' loading="lazy"';
    return `<div class="anim" ${big ? "" : `data-act="zoom" data-img="${esc(id)}" role="button" aria-label="Büyüt"`}>
      <img src="${imgSrc(id, 0)}" alt="${esc(alt)} başlangıç"${l}>
      <img class="f1" src="${imgSrc(id, 1)}" alt="${esc(alt)} bitiş"${l}>
    </div>`;
  }
  // "07.15 · 25–30 dk yürüyüş" → saat + metin
  const splitTime = (s) => { const m = s.match(/^(\d{1,2}[.:]\d{2})\s*[·•\-–]?\s*(.*)$/); return m ? [m[1], m[2]] : ["", s]; };
  function stepHTML(ic, label, text) {
    const [t, rest] = splitTime(text);
    return `<div class="step"><span class="step-ico">${icon(ic)}</span><div><div class="step-label">${label}${t ? ` <span class="step-time">${esc(t)}</span>` : ""}</div><div class="step-text">${esc(rest)}</div></div></div>`;
  }
  // ---------- Kas etiketi (spor aletlerindeki gibi: ana kaslar kırmızı, yardımcılar turuncu) ----------
  // Kodlar: ch göğüs · fd ön omuz · sd yan omuz · rd arka omuz · tr trapez · bi pazı · tri arka kol · fa önkol
  // ab karın · ob yan karın · la kanat · mb sırt ortası · lb bel · gl kalça · qu ön bacak · ha arka bacak · ad iç bacak · abd dış kalça · ca baldır
  const MUS_TR = { ch: "göğüs", chu: "üst göğüs", chm: "orta göğüs", chl: "alt göğüs", fd: "ön omuz", sd: "yan omuz", rd: "arka omuz", tr: "trapez", bi: "pazı", tri: "arka kol", fa: "önkol", ab: "karın", ob: "yan karın", la: "kanat (sırt yanları)", mb: "sırt ortası", lb: "bel", gl: "kalça", qu: "ön bacak", ha: "arka bacak", ad: "iç bacak", abd: "dış kalça", ca: "baldır" };
  // Bizim kodlar -> kas haritasındaki bölgeler (yan omuz ayrı çizilmediği için ön ve arka deltoid birlikte)
  const POLY_OF = {
    ch: ["CHEST_UP", "CHEST_MID", "CHEST_LOW"], chu: ["CHEST_UP"], chm: ["CHEST_MID"], chl: ["CHEST_LOW"], fd: ["FRONT_DELTOIDS"], sd: ["FRONT_DELTOIDS", "BACK_DELTOIDS"], rd: ["BACK_DELTOIDS"], tr: ["TRAPEZIUS", "NECK"],
    bi: ["BICEPS"], tri: ["TRICEPS"], fa: ["FOREARM"], ab: ["ABS"], ob: ["OBLIQUES"], la: ["UPPER_BACK"], mb: ["UPPER_BACK"],
    lb: ["LOWER_BACK"], gl: ["GLUTEAL"], qu: ["QUADRICEPS"], ha: ["HAMSTRING"], ad: ["ADDUCTOR"], abd: ["ABDUCTORS"],
    ca: ["CALVES", "LEFT_SOLEUS", "RIGHT_SOLEUS"],
  };
  const parseMus = (mus) => { const [ps, ss] = String(mus || "").split("|"); const p = (ps || "").split(",").filter(Boolean); return { p, s: (ss || "").split(",").filter((x) => x && !p.includes(x)) }; };
  function musclesFor(en, t) {
    if (t && t.mus) return t.mus;
    const id = imgFor(en);
    return splitChest((id && typeof EX_MUS !== "undefined" && EX_MUS[id]) || "", `${en} ${id || ""}`);
  }
  // Hazır listede göğüs tek kod ("ch"): hareketin açısına göre üst / orta / alt göğse çevrilir
  function splitChest(mus, name) {
    const n = name.toLowerCase().replace(/[_-]/g, " ");
    let { p, s } = parseMus(mus);
    const main = p.includes("ch");
    if ((!main && !s.includes("ch")) || /stretch/.test(n)) return mus;
    const pushUp = /push ?up/.test(n);
    // Şınavda ters: eller yüksekteyse alt, ayaklar yüksekteyse üst göğüs çalışır
    const up = pushUp ? /decline|elevated|feet on/.test(n) : /incline|low cable|shoulder|overhead|military|front raise/.test(n);
    const low = pushUp ? /incline/.test(n) : /decline|\bdips?\b|cross ?over/.test(n);
    const part = up ? "chu" : low ? "chl" : "chm";
    p = p.map((k) => (k === "ch" ? part : k));
    s = s.map((k) => (k === "ch" ? part : k));
    if (main) s = [...(part === "chm" ? ["chu", "chl"] : ["chm"]), ...s];
    return `${p.join(",")}|${s.join(",")}`;
  }
  let gradSeq = 0;
  const FEEL = { ch: "Göğsünde.", chu: "Göğsün üst kısmında, köprücük kemiğinin altında.", chm: "Göğsün ortasında.", chl: "Göğsün alt kısmında.", fd: "Omzunun önünde.", sd: "Omzunun yan tarafında.", rd: "Omzunun arkasında.", tr: "Boyunla omuz arasında.", bi: "Kolunun önünde, pazıda.", tri: "Kolunun arkasında, dirsekle omuz arasında.", fa: "Dirsekle bilek arasında.", la: "Koltuk altından beline inen kaslarda.", mb: "Kürek kemiklerinin arasında.", lb: "Belinin iki yanında, hafifçe.", gl: "Kalçanda.", qu: "Uyluğunun ön tarafında.", ha: "Uyluğunun arkasında.", ad: "Uyluğunun iç tarafında.", abd: "Kalçanın dış yanında.", ca: "Baldırında.", ab: "Karnının ön tarafında.", ob: "Karnının yanlarında." };
  const KIND = { ch: "Göğüs", chu: "Göğüs", chm: "Göğüs", chl: "Göğüs", fd: "Omuz", sd: "Omuz", rd: "Omuz", tr: "Trapez", bi: "Ön kol", tri: "Arka kol", fa: "Bilek", la: "Sırt", mb: "Sırt", lb: "Bel", gl: "Kalça", qu: "Bacak", ha: "Bacak", ad: "Bacak", abd: "Kalça", ca: "Baldır", ab: "Karın", ob: "Karın" };
  // Hareketin ana bölgesi, adının yanında: "(Göğüs hareketi)"
  function kindHTML(en, imgs = stored.imgs) {
    const k = KIND[itemMain({ id: imgFor(en, imgs), en, mus: targetFor(en)?.mus })];
    return k ? ` <span class="kind">(${k} hareketi)</span>` : "";
  }
  const capTr = (s) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
  const musNames = (list) => capTr(list.map((k) => MUS_TR[k] || k).join(" · "));
  const musTarget = (p) => ({ m: musNames(p), f: FEEL[p[0]] || "" });
  function figureSVG(side, p, s) {
    if (typeof MUSCLE_POLY === "undefined") return "";
    const main = new Set(p.flatMap((k) => POLY_OF[k] || []));
    const sec = new Set(s.flatMap((k) => POLY_OF[k] || []));
    const g = "mg" + (++gradSeq);
    const vb = side === "front" ? "0 0 1000 1960" : "0 0 1000 2210";
    const polys = MUSCLE_POLY[side].map(([m, pts]) => {
      const cls = main.has(m) ? "pm" : sec.has(m) ? "ps" : m === "HEAD" || m === "KNEES" ? "pb" : "pn";
      const fill = cls === "pm" ? `url(#${g}r)` : cls === "ps" ? `url(#${g}o)` : `url(#${g}n)`;
      return pts.map((pt) => `<polygon class="${cls}" points="${pt}" fill="${fill}"/>`).join("");
    }).join("");
    // Renk geçişleri: sol üstten ışık alıyormuş gibi (hafif 3B etkisi)
    return `<svg viewBox="${vb}" class="fig-${side}" aria-hidden="true"><defs>
      <linearGradient id="${g}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6b5e"/><stop offset="1" stop-color="#c62828"/></linearGradient>
      <linearGradient id="${g}o" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb74d"/><stop offset="1" stop-color="#ef6c00"/></linearGradient>
      <linearGradient id="${g}n" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9aa1ad"/><stop offset="1" stop-color="#5f6672"/></linearGradient>
    </defs>${polys}</svg>`;
  }
  const BACK_FIRST = ["rd", "tri", "la", "mb", "lb", "gl", "ha"];
  // Görselin köşesindeki küçük etiket
  function musclePlacardHTML(mus) {
    const { p, s } = parseMus(mus);
    if (!p.length && !s.length) return "";
    const figs = [figureSVG("front", p, s), figureSVG("back", p, s)];
    if (BACK_FIRST.some((k) => p.includes(k))) figs.reverse();
    return `<button class="muscle-tag" data-act="muscles" data-mus="${esc(mus)}" aria-label="Çalışan kaslar: ${esc(p.map((k) => MUS_TR[k] || k).join(", "))}">${figs.join("")}</button>`;
  }
  // Büyük hali (dokununca)
  function muscleBigHTML(mus) {
    const { p, s } = parseMus(mus);
    const figs = [`<figure>${figureSVG("front", p, s)}<figcaption>Ön</figcaption></figure>`, `<figure>${figureSVG("back", p, s)}<figcaption>Arka</figcaption></figure>`];
    if (BACK_FIRST.some((k) => p.includes(k))) figs.reverse();
    return `<div class="muscle-big">
      <div class="muscle-big-figs">${figs.join("")}</div>
      <div class="muscle-big-legend">
        <span><i class="lg-main"></i><b>Ana kas:</b> ${esc(p.map((k) => MUS_TR[k] || k).join(", "))}</span>
        ${s.length ? `<span><i class="lg-sec"></i><b>Yardımcı:</b> ${esc(s.map((k) => MUS_TR[k] || k).join(", "))}</span>` : ""}
        <small>Kırmızı bölgelerde yanma hissetmelisin.</small>
      </div>
    </div>`;
  }
  function targetHTML(t) {
    if (!t) return "";
    return `<details class="target"><summary>Nerede hissetmelisin?</summary>
      <div class="target-row">${icon("target")}<div><span class="t-label">Çalışan bölge</span><b>${esc(t.m)}</b></div></div>
      <div class="target-row">${icon("flame")}<div><span class="t-label">Nerede yanmalı</span>${esc(t.f)}</div></div>
      ${t.w ? `<div class="target-warn">${esc(t.w)}</div>` : ""}
    </details>`;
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

    const key = iso(d);
    if (isSkipped(key)) {
      sec.innerHTML = `
        <section class="hero rest">
          <div class="hero-eyebrow">${esc(dateTxt)}</div>
          <div class="rest-ico">${icon("x")}</div>
          <h2>Antrenman yapılmadı</h2>
          <p>Programda ${esc(day.title)} vardı${key >= shiftFrom() ? "; sıradaki antrenman gününe kaydı" : ""}. Yürüyüş yaptıysan ekleyebilirsin.</p>
          <div class="skip-actions">
            <button class="btn primary" data-walk-add="${key}">${icon("walk")} Yürüyüş ekle</button>
            ${skipBtn(key, false, "btn", "Geri al")}
          </div>
        </section>`;
      return;
    }

    const chg = changes().filter((c) => c.title === day.title);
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

    if (chg.length > 1) html += `<div class="chg-bar"><span><i class="red-dot"></i>Bu günde ${chg.length} değişiklik var</span><button class="btn sm" data-chg-all="${esc(day.title)}">Hepsini onayla</button></div>`;
    day.exercises.forEach((ex, i) => {
      const img = imgFor(ex.en), c = chg.find((x) => x.now && x.now.en === ex.en && x.now.tr === ex.tr);
      const yt = "https://www.youtube.com/results?search_query=" + encodeURIComponent(ex.en + " nasıl yapılır");
      html += `
      <article class="ex">
        <div class="ex-media">
          ${animHTML(img, ex.tr)}
          <span class="ex-num">${i + 1}</span>
          <span class="ex-target">${ex.sets} × ${esc(ex.reps)}</span>
          ${musclePlacardHTML(musclesFor(ex.en, targetFor(ex.en)))}
        </div>
        <div class="ex-body">
          ${c ? `<button class="chg-chip" data-chg="${esc(c.id)}"><i class="red-dot"></i>${c.was ? "Değişti" : "Yeni"} · bak ve onayla</button>` : ""}
          <h3>${esc(ex.tr)}${kindHTML(ex.en)}</h3>
          <div class="en">${esc(ex.en)}</div>
          ${ex.desc ? `<p class="ex-desc">${esc(ex.desc)}</p>` : ""}
          ${targetHTML(targetFor(ex.en))}
          <div class="ex-foot">
            <span class="rest-time">${icon("clock")} ${i < 3 ? "75–90 sn" : "60 sn"} ara</span>
            <span class="ex-actions">
              <button class="btn sm" data-swap="${esc(ex.en)}" data-tr="${esc(ex.tr)}" data-title="${esc(day.title)}">${icon("swap")} Değiştir</button>
              <a class="btn sm" href="${yt}" target="_blank" rel="noopener">${icon("play")} Video</a>
            </span>
          </div>
        </div>
      </article>`;
    });

    for (const c of chg.filter((x) => !x.now)) html += `<button class="chg-gone" data-chg="${esc(c.id)}"><i class="red-dot"></i><span><b>${esc(c.was.tr)}</b> çıkarıldı</span>${icon("right")}</button>`;
    if (R.after) html += `<div class="finish">${icon("walk")}<div><b>Ağırlık bitti mi?</b><br><span>${esc(R.after)}</span></div></div>`;
    sec.innerHTML = html;
  }

  // Yapılmayan günden Kalori'deki yürüyüş satırına geç
  $("#view-plan").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-walk-add]");
    if (!b) return;
    calDate = b.dataset.walkAdd; previewDay = null; quickOpen = true;
    goView("cal");
    $("#qMin")?.closest(".quick-row").scrollIntoView({ block: "center" });
  });
  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act]");
    if (!el || !el.closest("main")) return;
    if (el.dataset.act === "muscles") {
      ev.preventDefault();
      ev.stopPropagation();
      const lb = $("#lightbox");
      lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Kapat">${icon("x")}</button>${muscleBigHTML(el.dataset.mus)}`;
      lb.hidden = false;
      return;
    }
    if (el.dataset.act === "zoom") {
      ev.preventDefault();
      const lb = $("#lightbox");
      lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Kapat">${icon("x")}</button>${animHTML(el.dataset.img, "", true)}`;
      lb.hidden = false;
    }
  });
  $("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $("#lightbox").hidden = true; if (!$("#sheet").hidden) closeSheet(); } });

  // ---------- Düzenle ----------
  var draftImgs = { ...stored.imgs };
  var draftTargets = { ...(stored.targets || {}) };
  let aiUndo = null; // Gemini değişikliğinden önceki metin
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
    return gemini(EDIT_SYS, [{ text: `Mevcut program:\n${current}\n\nİstenen değişiklik:\n${ask}\n\nGörseli olan İngilizce hareket adları:\n${names}` }], 0.3, null, true, false, "edit");
  }
  function aiCardHTML(txt = "") {
    return `<h2>${icon("sparkle")} Gemini ile değiştir</h2>
      <textarea id="aiEdit" rows="1" placeholder="Ne değişsin? Örn: Salı dips yerine başka bir arka kol hareketi koy.">${esc(txt)}</textarea>
      <div class="btn-row ai-actions">
        <button class="btn primary" id="aiGo">${icon("sparkle")} Değiştir</button>
        ${aiUndo != null ? `<button class="btn primary save-btn" id="aiSave">Kaydet</button><button class="btn" id="aiUndo">Geri al</button>` : ""}
      </div>
      <div id="aiMsg" class="small" style="margin-top:8px">${!localStorage.getItem("fitness-gemini-key") ? `<span class="muted">Bunun için <button class="linkbtn" data-goto="settings">Ayarlar</button>'dan Gemini anahtarını gir.</span>` : ""}</div>
      ${modelSelectHTML("edit")}`;
  }
  // Gemini'nin önerdiği program önizlemeye konur; Kaydet / Geri al ile karar verilir
  function applyProposal(text, targets) {
    const ta = $("#progText");
    if (!ta) return;
    if (aiUndo == null) aiUndo = ta.value;
    ta.value = text.trim() + "\n";
    for (const [en, tg] of Object.entries(targets || {})) if (tg && tg.m && tg.f) draftTargets[enKey(en)] = { m: String(tg.m), f: String(tg.f), w: String(tg.w || "") };
    renderPreview();
    renderApplyBar();
  }
  function renderApplyBar(note) {
    const bar = $("#applyBar");
    if (!bar) return;
    bar.innerHTML = aiUndo != null
      ? `<div class="card apply-bar"><span>Önerilen değişiklik önizlemede, henüz kaydedilmedi.</span>
          <div class="btn-row"><button class="btn primary" id="aiSave">Kaydet</button><button class="btn" id="aiUndo">Geri al</button></div>
          <div id="aiMsg" class="small"></div></div>`
      : note ? `<div class="card apply-bar"><div id="aiMsg" class="small ${note.cls || ""}">${esc(note.text)}</div></div>` : "";
  }
  function renderEdit() {
    const sec = $("#view-edit");
    if (!$("#progText")) {
      sec.innerHTML = `
        <div id="editChatWrap">${chatCardHTML("edit")}</div>
        <div id="applyBar"></div>
        <div id="progPrev"></div>
        <details class="card manual-edit">
          <summary>Şablonla düzenle</summary>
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
        </details>`;
      $("#progText").value = stored.text;
      renderPreview();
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
      <p class="muted small">Programın GitHub'a kaydedilmesi için <b>bir kere</b> anahtar gir. Anahtar senin sunucunda saklanır: bir kere girmen yeter, telefonda ve bilgisayarda çalışır.</p>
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
          ${id ? `<button class="thumb-btn" data-act="zoom" data-img="${esc(id)}" aria-label="Büyüt"><img class="thumb" src="${imgSrc(id, 0)}" alt="" loading="lazy"></button>` : `<div class="thumb none">?</div>`}
          <span class="grow"><b>${esc(ex.tr)}</b>${kindHTML(ex.en, draftImgs)}<br><span class="muted small">${esc(ex.en)} · <span class="nowrap">${ex.sets} × ${esc(ex.reps)}</span></span></span>
          <button class="btn sm" data-swap="${esc(ex.en)}" data-tr="${esc(ex.tr)}" data-title="${esc(w.title)}">Değiştir</button>
        </div>`;
      }).join("")}</div>`;
    });
    const off = res.week.map((w, k) => (w ? null : DAY_NAMES[k])).filter(Boolean);
    const dirty = $("#progText").value !== stored.text || JSON.stringify(draftImgs) !== JSON.stringify(stored.imgs || {});
    html = (dirty ? `<div class="card ok-card">Kaydedilmemiş değişiklik var · Off: <b>${esc(off.join(", ") || "yok")}</b> · <button class="linkbtn" id="aiSave2">Kaydet</button></div>` : "") + html;
    box.innerHTML = html;
    return res;
  }
  const msg = (t, cls = "") => { for (const id of ["#progMsg", "#aiMsg"]) { const m = $(id); if (m) { m.className = "small " + cls; m.textContent = t; } } };
  $("#view-edit").addEventListener("click", async (ev) => {
    const t = ev.target;
    if (t.id === "aiGo") {
      const ask = $("#aiEdit").value.trim();
      const am = (s, c = "") => { $("#aiMsg").className = "small " + c; $("#aiMsg").textContent = s; };
      if (!gemKey()) { am("Önce Ayarlar'dan Gemini anahtarını gir.", "bad"); return; }
      if (ask.length < 5) { am("Ne değişsin, yaz.", "bad"); return; }
      t.disabled = true;
      am("Gemini programı güncelliyor…");
      try {
        const before = $("#progText").value;
        const r = await aiEditProgram(before, ask);
        const res = parseProgram(r.text || "");
        if (res.errors.length) throw new Error("Gemini'nin yazdığı program şablona uymadı (" + res.errors[0] + "). Tekrar dene ya da daha net yaz.");
        aiUndo = before;
        clearDraft("aiEdit");
        $("#progText").value = r.text.trim() + "\n";
        for (const [en, tg] of Object.entries(r.targets || {})) if (tg && tg.m && tg.f) draftTargets[enKey(en)] = { m: String(tg.m), f: String(tg.f), w: String(tg.w || "") };
        $("#aiCard").innerHTML = aiCardHTML(ask); // Kaydet + Geri al görünsün
        renderPreview();
        const am2 = $("#aiMsg"); am2.className = "small good";
        am2.textContent = "✓ " + (r.summary || "Program güncellendi.") + " Aşağıda kontrol et, beğendiysen Kaydet'e bas." + (lastNote ? " (" + lastNote + ")" : "");
      } catch (e) {
        am("Değiştirilemedi: " + (e instanceof SyntaxError ? "Gemini'nin cevabı okunamadı, tekrar dene" : e.message), "bad");
      }
      t.disabled = false;
      return;
    }
    if (t.id === "aiUndo") {
      if (aiUndo != null) { $("#progText").value = aiUndo; aiUndo = null; draftSwaps = []; }
      renderPreview();
      renderApplyBar({ text: "Geri alındı, program eski haline döndü." });
      return;
    }
    if (t.id === "progPreview") { renderPreview(); msg(""); return; }
    if (t.id === "aiSave" || t.id === "aiSave2") {
      aiUndo = null;
      renderApplyBar({ text: "Kaydediliyor…" });
      $("#progSave").click();
      return;
    }
    if (t.id === "progSave") {
      const res = renderPreview();
      if (res.errors.length) { msg("Kaydedilmedi: önce hataları düzelt.", "bad"); return; }
      const p = { text: $("#progText").value, imgs: draftImgs, targets: draftTargets, savedAt: Date.now() };
      const order = () => PROGRAM.week.map((w) => w?.tag || "").join("|"), before = order();
      const prevText = stored.text;
      useProgram(p);
      // Değişen hareketler Program'da işaretlensin (elle "Değiştir"le seçilenler hariç)
      let baseText = log.base?.t || prevText;
      for (const w of draftSwaps) baseText = approveSwap(baseText, w.text, w.sw, w.raw);
      draftSwaps = [];
      log.base = { t: baseText, u: Date.now() };
      pruneBase();
      // eski programdan kalan off günü seçimlerini sıfırla: yeni programın OFF günü geçerli olsun
      for (const k of Object.keys(log)) if (k.startsWith("w:")) delete log[k];
      // gün sırası değiştiyse eski "yapmadım" kaydırması yeni programa taşınmasın
      if (order() !== before) log.r = { d: iso(today), u: Date.now() };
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
      renderPreview();
      msg("Varsayılan program yüklendi. Geçerli olması için Kaydet'e bas.");
      return;
    }
  });

  // ---------- Değişen hareketler: onayla / eski haline al ----------
  // log.base.t: son onaylanan program metni. Gemini ya da şablonla kaydedilen program bununla karşılaştırılır.
  // Sadece hareket ya da set × tekrar değişmişse sayılır; açıklama ve Türkçe ad düzeltmeleri sayılmaz.
  function exBlocks(text) {
    const out = [];
    String(text || "").split("\n").forEach((raw, line) => {
      const l = raw.trim();
      if (l.startsWith("#")) { out.push({ title: l.slice(l.indexOf(":") + 1).trim(), head: raw, line, ex: [] }); return; }
      const p = l.replace(/^[-•*]\s*/, "").split("|").map((x) => x.trim());
      if (!out.length || l.startsWith("//") || p.length < 3) return;
      const b = out[out.length - 1];
      b.ex.push({ raw, line, at: b.ex.length, tr: p[0], en: p[1], key: enKey(p[1]), sr: p[2].toLowerCase().replace(/\s+/g, "").replace(/[×*]/g, "x").replace(/-/g, "–") });
    });
    return out;
  }
  function progDiff(base, text) {
    const olds = exBlocks(base), news = exBlocks(text), free = new Set(olds), list = [];
    const shared = (a, b) => a.ex.filter((x) => b.ex.some((y) => y.key === x.key)).length;
    // Her gün, içindeki hareketlere en çok benzeyen eski günle eşleşir; hiç benzemiyorsa aynı sıradakiyle
    const match = new Map();
    for (const n of news) {
      const o = [...free].sort((a, b) => shared(b, n) - shared(a, n))[0];
      if (o && shared(o, n)) { match.set(n, o); free.delete(o); }
    }
    news.forEach((n, i) => { if (!match.has(n) && free.has(olds[i])) { match.set(n, olds[i]); free.delete(olds[i]); } });
    for (const n of news) {
      const o = match.get(n) || null;
      const gone = o ? o.ex.filter((x) => !n.ex.some((y) => y.key === x.key)) : [];
      for (const x of n.ex) {
        const same = o && o.ex.find((y) => y.key === x.key);
        if (same) { if (same.sr !== x.sr) list.push({ n, o, was: same, now: x }); continue; }
        const k = gone.findIndex((y) => y.at === x.at), was = gone.length ? gone.splice(k < 0 ? 0 : k, 1)[0] : null;
        list.push({ n, o, was, now: x });
      }
      for (const was of gone) list.push({ n, o, was, now: null });
    }
    return list.map((c) => ({ ...c, title: c.n.title, id: `${c.n.title}|${c.now?.key || ""}|${c.was?.key || ""}` }));
  }
  const changes = () => (log.base?.t ? progDiff(log.base.t, stored.text) : []);
  const putLine = (text, line, raw) => { const l = text.split("\n"); if (raw == null) l.splice(line, 1); else l[line] = raw; return l.join("\n"); };
  // Güne hareket ekler: istenen sıraya, yoksa günün sonuna
  function addLine(text, block, at, raw) {
    const l = text.split("\n"), prev = block.ex[Math.min(at, block.ex.length) - 1];
    l.splice((prev ? prev.line : block.line) + 1, 0, raw);
    return l.join("\n");
  }
  // Değişikliği onaylanan programa işler
  function approveIn(base, c, raw = c.now?.raw) {
    if (c.was) return putLine(base, c.was.line, c.now ? raw : null);
    return c.o ? addLine(base, c.o, c.now.at, raw) : `${base.replace(/\s+$/, "")}\n\n${c.n.head}\n${raw}\n`;
  }
  function pruneBase() { if (log.base && !changes().length) delete log.base; }
  // "Değiştir"le elle seçilen hareket işaretlenmez: onaylanan programda da aynısı yapılır
  function approveSwap(base, text, sw, raw) {
    const c = progDiff(base, text).find((x) => x.title === sw.title && x.now && x.now.en === sw.en && x.now.tr === sw.tr);
    if (c) return approveIn(base, c, raw);
    const key = enKey(sw.en), b = exBlocks(base).filter((x) => x.ex.some((y) => y.key === key)).sort((x, y) => (y.title === sw.title) - (x.title === sw.title))[0];
    return b ? putLine(base, b.ex.find((y) => y.key === key).line, raw) : base;
  }
  let draftSwaps = []; // Düzenle'de Kaydet'i bekleyen elle değişiklikler
  // Programı kaydeder ve GitHub'a yollar
  function commitProgram(text, imgs, title, what) {
    const p = { text, imgs, targets: stored.targets || {}, savedAt: Date.now() };
    if (!useProgram(p)) { toast("Değiştirilemedi", "Program okunamadı.", true); return false; }
    const y = window.scrollY;
    renderAll();
    if ($("#progText")) renderPreview();
    window.scrollTo(0, y);
    if (!token()) { toast(title, `${what}. Sadece bu cihazda; diğerleri için Ayarlar'dan GitHub'a bağlan.`); return true; }
    pushProgram(p).then(() => toast(title, what), (e) => toast("Sadece bu cihazda değişti", e.message, true));
    return true;
  }
  const srText = (x) => x.sr.replace("x", " × ");
  function openChange(id) {
    const c = changes().find((x) => x.id === id);
    if (!c) return;
    const side = (label, x) => { const img = x && imgFor(x.en); return `<div class="chg-side"><small>${label}</small>${x ? `${img ? animHTML(img, x.tr, true) : ""}<b>${esc(x.tr)}</b><span class="muted small">${esc(srText(x))}</span>` : `<span class="chg-none">Yok</span>`}</div>`; };
    swap = null;
    $("#sheet").innerHTML = `<div class="sheet-panel swap" role="dialog" aria-label="Değişen hareket">
      <div class="swap-head"><div><h3>${!c.was ? "Yeni hareket eklendi" : !c.now ? "Hareket çıkarıldı" : c.was.key === c.now.key ? "Set sayısı değişti" : "Hareket değişti"}</h3></div>
        <button class="icon-btn ghost" data-sheet-close aria-label="Kapat">${icon("x")}</button></div>
      <div class="chg-sides">${side("Önceki", c.was)}${side("Şimdi", c.now)}</div>
      <div class="swap-actions"><button class="btn" data-chg-undo="${esc(c.id)}">Eski haline al</button><button class="btn primary" data-chg-ok="${esc(c.id)}">Onayla</button></div>
    </div>`;
    $("#sheet").hidden = false;
    requestAnimationFrame(() => $("#sheet").classList.add("open"));
  }
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-chg], [data-chg-ok], [data-chg-undo], [data-chg-all]");
    if (!t) return;
    const d = t.dataset;
    if (d.chg != null) { openChange(d.chg); return; }
    const keepY = () => { const y = window.scrollY; renderAll(); window.scrollTo(0, y); };
    if (d.chgAll != null) {
      for (let c, n = 0; n < 60 && (c = changes().find((x) => x.title === d.chgAll)); n++) log.base = { t: approveIn(log.base.t, c), u: Date.now() };
      pruneBase(); save(); keepY(); toast("Değişiklikler onaylandı");
      return;
    }
    const c = changes().find((x) => x.id === (d.chgOk ?? d.chgUndo));
    closeSheet();
    if (!c) return;
    if (d.chgOk != null) { log.base = { t: approveIn(log.base.t, c), u: Date.now() }; pruneBase(); save(); keepY(); toast("Onaylandı"); return; }
    const text = c.now ? putLine(stored.text, c.now.line, c.was ? c.was.raw : null) : addLine(stored.text, c.n, c.was.at, c.was.raw);
    if (!commitProgram(text, stored.imgs, "Eski haline alındı", c.was ? c.was.tr : `${c.now.tr} çıkarıldı`)) return;
    pruneBase(); save(); keepY();
  });

  // ---------- Hareketi değiştir: aynı kastan kolay hareketler, büyük izle, değiştir / vazgeç ----------
  const GROUPS = { push: ["ch", "chu", "chm", "chl", "fd", "sd", "tri"], pull: ["la", "mb", "rd", "bi", "tr", "fa"], leg: ["qu", "ha", "gl", "abd", "ad", "ca", "lb"], core: ["ab", "ob"] };
  const GROUP_TR = { push: "itiş", pull: "çekiş", leg: "bacak", core: "karın" };
  const groupOf = (m) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(m)) || "";
  const family = (m) => (m.startsWith("ch") ? "ch" : m === "ob" ? "ab" : m);
  const KNEE = /squat|lunge|leg press|jump|step|sprint|\bhop|bound|\bclean|jerk|snatch|thruster/i; // dizi zorlayanlar
  // Aramada bölge adları (Türkçe harf kullanmadan da yazılabilir): "omuz", "arka kol", "üst göğüs makine"…
  const REGIONS = {
    "omuz": ["fd", "sd", "rd"], "ön omuz": ["fd"], "yan omuz": ["sd"], "arka omuz": ["rd"], "trapez": ["tr"],
    "göğüs": ["chu", "chm", "chl", "ch"], "üst göğüs": ["chu"], "orta göğüs": ["chm"], "alt göğüs": ["chl"],
    "kol": ["bi", "tri", "fa"], "arka kol": ["tri"], "triceps": ["tri"], "ön kol": ["bi"], "pazı": ["bi"], "biceps": ["bi"], "bilek": ["fa"],
    "sırt": ["la", "mb", "lb"], "kanat": ["la"], "bel": ["lb"],
    "bacak": ["qu", "ha", "gl", "abd", "ad", "ca"], "ön bacak": ["qu"], "arka bacak": ["ha"], "iç bacak": ["ad"], "dış bacak": ["abd"], "kalça": ["gl", "abd"], "baldır": ["ca"],
    "karın": ["ab", "ob"], "yan karın": ["ob"], "itiş": GROUPS.push, "push": GROUPS.push, "çekiş": GROUPS.pull, "pull": GROUPS.pull,
  };
  const TOOLS = { makine: "machine|leverage|smith", kablo: "cable|pulldown|pushdown|pulley", dambil: "dumbbell|hammer", halat: "rope", sehpa: "bench|incline" };
  const fold1 = (s) => lc(s).replace(/[ğüşıöç]/g, (c) => ({ ğ: "g", ü: "u", ş: "s", ı: "i", ö: "o", ç: "c" }[c])).replace(/\s+/g, " ").trim();
  // { codes, title, rest, part }: rest = bölge dışındaki kelimeler; part = adın sadece başı yazılmış ("omu")
  function regionOf(q) {
    const f = fold1(q), names = Object.keys(REGIONS).sort((a, b) => b.length - a.length);
    const full = names.find((n) => ` ${f} `.includes(` ${fold1(n)} `));
    if (full) return { codes: REGIONS[full], title: full, rest: ` ${f} `.replace(` ${fold1(full)} `, " ").trim(), part: false };
    const hits = f.length >= 3 ? names.filter((n) => fold1(n).startsWith(f)).sort((a, b) => a.length - b.length) : [];
    return hits.length ? { codes: [...new Set(hits.flatMap((n) => REGIONS[n]))], title: hits.length === 1 ? hits[0] : "", rest: "", part: true } : null;
  }
  const nameHas = (x, words) => {
    const n = fold1(`${x.tr} ${x.en}`);
    return words.every((w) => { const t = w.length >= 4 && Object.keys(TOOLS).find((k) => k.startsWith(w) || w.startsWith(k)); return n.includes(w) || (t && new RegExp(TOOLS[t]).test(n)); });
  };
  const itemMus = (x) => x.mus || TARGETS[enKey(x.en)]?.mus || splitChest((typeof EX_MUS !== "undefined" && EX_MUS[x.id]) || "", `${x.en} ${x.id}`);
  const itemMain = (x) => parseMus(itemMus(x)).p[0] || "";
  const SWAP_STEP = 40; // aramada bir seferde gösterilen hareket sayısı
  let swap = null; // { tr, en, title, edit, q, pick, limit, top }
  const swapImgs = () => (swap.edit ? draftImgs : stored.imgs);
  const swapText = () => (swap.edit ? $("#progText").value : stored.text);
  function swapList() {
    const curId = imgFor(swap.en, swapImgs());
    const main = itemMain({ id: curId, en: swap.en }), group = groupOf(main);
    // O günde zaten olan hareketler önerilmez
    const day = parseProgram(swapText()).week.find((w) => w && w.title === swap.title);
    const used = new Set((day ? day.exercises : []).map((e) => imgFor(e.en, swapImgs())));
    const q = swap.q.trim(), fits = (x) => !used.has(x.id) && (!group || groupOf(itemMain(x)) === group);
    if (q) {
      const reg = regionOf(q), words = fold1(reg ? reg.rest : q).split(" ").filter(Boolean);
      const seen = new Set(), take = (list) => list.filter((x) => !used.has(x.id) && !seen.has(x.id) && seen.add(x.id));
      const all = EX_INDEX.map(([id, name]) => EASY.find((x) => x.id === id) || { id, tr: name, en: name, desc: "" });
      let found = [];
      if (reg) { // bölge yazıldı: o bölgenin hareketleri, itiş / çekiş ayrımı olmadan; kolaylar ve şimdiki kas önce
        const inReg = (x) => reg.codes.includes(itemMain(x)) && nameHas(x, words) && !/stretch|smr/i.test(x.en);
        const near = (list) => [...list].sort((a, b) => (itemMain(b) === main) - (itemMain(a) === main));
        found = [...near(take(EASY.filter(inReg))), ...near(take(all.filter(inReg))).sort((a, b) => KNEE.test(a.en) - KNEE.test(b.en))];
      }
      if (!reg || reg.part) {
        const w = reg ? [fold1(q)] : words;
        found = [...found, ...take([...EASY, ...all].filter((x) => fits(x) && nameHas(x, w)))];
        if (!found.length) found = take(search(q, 40).map((e) => all.find((x) => x.id === e.id)).filter(fits));
      }
      return { main, group, title: reg?.title, found };
    }
    const pool = EASY.filter(fits);
    return { main, group, same: pool.filter((x) => family(itemMain(x)) === family(main)), other: pool.filter((x) => family(itemMain(x)) !== family(main)) };
  }
  const swapGrid = (list) => `<div class="pick-grid">${list.map((x) => `<button data-swap-pick="${esc(x.id)}"><img src="${imgSrc(x.id, 0)}" alt="" loading="lazy"><b>${esc(x.tr)}</b><small>${esc(musNames(parseMus(itemMus(x)).p.slice(0, 1)))}${KNEE.test(x.en) ? ` · <span class="bad">dizi zorlar</span>` : ""}</small></button>`).join("")}</div>`;
  function swapResults() {
    const r = swapList();
    if (r.found) return r.found.length ? `${r.title ? `<h4>${esc(capTr(r.title))} hareketleri</h4>` : ""}${swapGrid(r.found.slice(0, swap.limit))}${r.found.length > swap.limit ? `<button class="btn block swap-more" data-swap-more>Daha fazla göster (${r.found.length - swap.limit})</button>` : ""}` : `<p class="muted small">${r.group ? `Bu adla ${GROUP_TR[r.group]} hareketi bulunamadı.` : "Sonuç yok."}</p>`;
    return `${r.same.length ? `<h4>Aynı bölge: ${esc(MUS_TR[family(r.main)] || "")}</h4>${swapGrid(r.same)}` : ""}
      ${r.other.length ? `<h4>${r.group ? `Diğer ${GROUP_TR[r.group]} hareketleri` : "Kolay hareketler"}</h4>${swapGrid(r.other)}` : ""}`;
  }
  function renderSwap() {
    const x = swap.pick;
    const t = x && (TARGETS[enKey(x.en)] || musTarget(parseMus(itemMus(x)).p));
    $("#sheet").innerHTML = `<div class="sheet-panel swap" role="dialog" aria-label="Hareketi değiştir">${x ? `
      <div class="ex-media">${animHTML(x.id, x.tr, true)}${musclePlacardHTML(itemMus(x)).replace("<button", "<div").replace("</button>", "</div>")}</div>
      <h3>${esc(x.tr)}</h3>
      ${x.tr !== x.en ? `<div class="muted small">${esc(x.en)}</div>` : ""}
      ${x.desc ? `<p>${esc(x.desc)}</p>` : ""}
      <p class="muted small"><b>${esc(t.m)}</b>${t.f ? ` · ${esc(t.f)}` : ""}</p>
      ${KNEE.test(x.en) ? `<p class="bad small">Bu hareket dizi zorlar; dizin için önerilmez.</p>` : ""}
      <p class="muted small">${esc(swap.tr)} yerine geçer.</p>
      <div class="swap-actions"><button class="btn" data-swap-back>Vazgeç</button><button class="btn primary" data-swap-ok>Bununla değiştir</button></div>
      <button class="linkbtn swap-img" data-swap-img>Hareket aynı kalsın, sadece görselini kullan</button>` : `
      <div class="swap-head"><div><h3>Yerine ne koyalım?</h3><span class="muted small">Şimdiki: ${esc(swap.tr)}</span></div>
        <button class="icon-btn ghost" data-sheet-close aria-label="Kapat">${icon("x")}</button></div>
      <input type="search" class="pick-q" id="swapQ" value="${esc(swap.q)}" placeholder="Ara: omuz, arka kol, makine…" aria-label="Hareket ara">
      <div id="swapRes">${swapResults()}</div>`}</div>`;
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-swap]");
    if (!b) return;
    swap = { tr: b.dataset.tr, en: b.dataset.swap, title: b.dataset.title, edit: !!b.closest("#view-edit"), q: "", pick: null, limit: SWAP_STEP, top: 0 };
    renderSwap();
    $("#sheet").hidden = false;
    requestAnimationFrame(() => $("#sheet").classList.add("open"));
  });
  // Programda o günün satırını yenisiyle değiştirir; set sayısı aynı kalır
  function swapLine(text, x) {
    let title = "";
    return text.split("\n").map((line) => {
      if (line.trim().startsWith("#")) { title = line.slice(line.indexOf(":") + 1).trim(); return line; }
      const p = line.replace(/^\s*[-•*]\s*/, "").split("|").map((s) => s.trim());
      if (title !== swap.title || p[1] !== swap.en || p[0] !== swap.tr) return line;
      const hold = /plank|side bridge/i.test(x.en), sec = /sn/.test(p[2]), sets = (p[2].match(/^\d+/) || ["3"])[0];
      const sr = hold === sec ? p[2] : `${sets}x${hold ? "30–45 sn" : "12–15"}`;
      return [x.tr, x.en, sr, x.desc].filter(Boolean).join(" | ");
    }).join("\n");
  }
  function applySwap(onlyImg) {
    const x = swap.pick, base = swapText();
    const clean = !swap.edit || (base === stored.text && JSON.stringify(draftImgs) === JSON.stringify(stored.imgs || {}));
    const text = onlyImg ? base : swapLine(base, x);
    const imgs = { ...swapImgs(), [enKey(onlyImg ? swap.en : x.en)]: x.id };
    closeSheet();
    if (!onlyImg && text === base) { toast("Değiştirilemedi", "Hareket programda bulunamadı.", true); return; }
    const raw = onlyImg ? "" : text.split("\n").find((l, n) => l !== base.split("\n")[n]);
    if (!clean) { // Düzenle'de kaydedilmemiş başka değişiklik var: önizlemeye ekle, Kaydet'i bekle
      if (!onlyImg) draftSwaps.push({ text: base, sw: { ...swap }, raw });
      $("#progText").value = text; draftImgs = imgs; renderPreview();
      toast("Önizlemeye eklendi", "Geçerli olması için Kaydet'e bas.");
      return;
    }
    if (!onlyImg && log.base) { log.base = { t: approveSwap(log.base.t, base, swap, raw), u: Date.now() }; }
    if (!commitProgram(text, imgs, onlyImg ? "Görsel değişti" : "Hareket değişti", onlyImg ? swap.tr : `${swap.tr} → ${x.tr}`)) return;
    if (log.base) { pruneBase(); save(); renderTabs(); }
  }
  $("#sheet").addEventListener("click", (ev) => {
    if (!swap) return;
    const pk = ev.target.closest("[data-swap-pick]");
    if (ev.target.closest("[data-swap-more]")) { swap.limit += SWAP_STEP; $("#swapRes").innerHTML = swapResults(); }
    else if (pk) {
      swap.top = $(".swap").scrollTop;
      const id = pk.dataset.swapPick, e = EX_INDEX.find((r) => r[0] === id);
      swap.pick = EASY.find((x) => x.id === id) || { id, tr: e[1], en: e[1], desc: "" };
      renderSwap();
    } else if (ev.target.closest("[data-swap-back]")) { swap.pick = null; renderSwap(); $(".swap").scrollTop = swap.top; }
    else if (ev.target.closest("[data-swap-ok]")) applySwap(false);
    else if (ev.target.closest("[data-swap-img]")) applySwap(true);
  });
  $("#sheet").addEventListener("input", (ev) => {
    if (ev.target.id === "swapQ") { swap.q = ev.target.value; swap.limit = SWAP_STEP; $("#swapRes").innerHTML = swapResults(); }
  });

  // ---------- Kalori (gün sonu raporu, günlük sohbet; Gemini ile) ----------
  const PROFILE_KEY = "fitness-profile-v1";   // { sex, age, height, weight, goal }
  const CAL_KEY = "fitness-cal-v1";           // { "2026-12-18": { text, foods, acts, intake, burn, base, deficit, note, u } }
  const CHAT_KEY = "fitness-chat-v1";         // eski: güne göre sohbetler (konuşmalara taşınır)
  const THREAD_KEY = "fitness-threads-v1";    // { id: { id, kind: "food"|"genel", created, msgs: [ {r:"u", t, meal?, imgs, ts} | {r:"m", d|x, ts} ] } }
  const ACTIVE_KEY = "fitness-active-thread"; // { food: id, genel: id }
  const GEM_KEY = "fitness-gemini-key";
  const GEM_MODEL_KEY = "fitness-gemini-model";
  const GEM_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"]; // kota dolarsa sırayla denenir
  let profile = readJSON(PROFILE_KEY) || {};
  let cal = readJSON(CAL_KEY) || {};
  // Silinen günler { tarih: silinme zamanı }: başka cihazın eski kopyası günü geri getirmesin
  const CAL_GONE_KEY = "fitness-cal-gone";
  let calGone = readJSON(CAL_GONE_KEY) || {};
  let threads = readJSON(THREAD_KEY) || {};
  const THREAD_GONE_KEY = "fitness-threads-gone"; // silinen sohbetler: { id: zaman } (başka cihazdan geri gelmesin)
  let threadGone = readJSON(THREAD_GONE_KEY) || {};
  // Eski güne göre sohbetleri tek bir "Ne yesem?" konuşmasına taşı
  function migrateChats(old) {
    const msgs = Object.values(old || {}).flat().filter((m) => m && m.ts).sort((a, b) => a.ts - b.ts);
    if (!msgs.length) return null;
    return { id: "food-eski", kind: "food", created: msgs[0].ts, msgs };
  }
  if (!Object.keys(threads).length) { const mt = migrateChats(readJSON(CHAT_KEY)); if (mt && !threadGone[mt.id]) threads[mt.id] = mt; }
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
  async function api(a, body, opts = {}) {
    const r = await fetch("api.php?a=" + a, body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...opts }
      : { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (r.status === 401 && j?.e === "login") { location.href = "./"; throw new Error("Giriş gerekiyor"); }
    if (!r.ok || !j) throw new Error((j && j.e) || "Sunucu hatası " + r.status);
    return j;
  }
  const keepLocal = () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    localStorage.setItem(CAL_KEY, JSON.stringify(cal));
    localStorage.setItem(CAL_GONE_KEY, JSON.stringify(calGone));
    localStorage.setItem(THREAD_GONE_KEY, JSON.stringify(threadGone));
    try { localStorage.setItem(THREAD_KEY, JSON.stringify(threads)); } catch { /* görseller sığmazsa sadece sunucuda kalır */ }
  };
  // ---------- Gönderilemeyenler: bağlantı gelince otomatik yeniden gönderilir ----------
  // Sadece anahtar saklanır ("calday:2026-12-22", "profile", "thread:<id>", "setting:<k>"); gövde gönderim anında güncel veriden kurulur.
  const RETRY_KEY = "fitness-retry";
  const retryQ = new Set(readJSON(RETRY_KEY) || []);
  let retryTimer = null, retrying = false;
  const saveRetry = () => localStorage.setItem(RETRY_KEY, JSON.stringify([...retryQ]));
  function sentOk(key) {
    if (retryQ.delete(key)) saveRetry();
    if (!retryQ.size && syncErr) { syncErr = ""; renderSync(); }
  }
  function sendFailed(key, e) {
    retryQ.add(key); saveRetry();
    syncErr = e.message; renderSync();
    if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = null; retryNow(); }, 15000);
  }
  function bodyFor(key) {
    const [a, ...rest] = key.split(":"), id = rest.join(":");
    if (a === "calday") return calBody(id);
    if (a === "profile") return profileOk() ? { profile } : null;
    if (a === "thread") return threads[id] ? { thread: threads[id] } : null;
    if (a === "threaddel") return { id };
    if (a === "setting") return SETTINGS[id] ? { k: id, v: SETTINGS[id].get(), u: setU[id] || Date.now() } : null;
    return null;
  }
  async function retryNow() {
    if (retrying || !server) return;
    if (!retryQ.size) { if (syncErr) { syncErr = ""; renderSync(); } return; }
    retrying = true;
    try {
      for (const key of [...retryQ]) {
        const body = bodyFor(key);
        if (!body) { retryQ.delete(key); saveRetry(); continue; }
        try { await api(key.split(":")[0], body); sentOk(key); }
        catch (e) { sendFailed(key, e); break; } // hâlâ bağlantı yok: sonra tekrar
      }
      if (!retryQ.size && syncErr) { syncErr = ""; renderSync(); }
    } finally { retrying = false; }
  }
  window.addEventListener("online", () => (server ? retryNow() : server === null && syncLoad()));
  document.addEventListener("click", (ev) => { if (ev.target.closest("[data-sync-retry]")) { if (server) retryNow(); else syncLoad(); } });
  function push(a, body, key) {
    keepLocal();
    if (!server) return Promise.resolve();
    return api(a, body).then(() => sentOk(key)).catch((e) => sendFailed(key, e));
  }
  const saveProfile = () => push("profile", { profile }, "profile");
  const calBody = (k) => (cal[k] ? { date: k, day: cal[k] } : { date: k, day: null, u: calGone[k] || Date.now() });
  function saveCalDay(k) {
    if (cal[k]) delete calGone[k]; else calGone[k] = Date.now();
    return push("calday", calBody(k), "calday:" + k);
  }
  function saveThread(id) {
    keepLocal();
    if (!server || !threads[id]) return Promise.resolve();
    return api("thread", { thread: threads[id] }).then((j) => {
      sentOk("thread:" + id);
      const t = threads[id];
      if (j.thread && t && j.thread.msgs.length !== t.msgs.length) {
        Object.assign(t, j.thread); // aynı nesne kalsın (gönderim sürerken referans bozulmasın)
        keepLocal();
        if (!busy[t.kind]) rerenderChat(t.kind);
      }
    }).catch((e) => sendFailed("thread:" + id, e));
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
    active: { get: () => active, set: (v) => { active = asObj(v); localStorage.setItem(ACTIVE_KEY, JSON.stringify(active)); }, has: () => Object.keys(active).length > 0 },
    models: { get: () => modelPref, set: (v) => { modelPref = asObj(v); localStorage.setItem(MODEL_PREF_KEY, JSON.stringify(modelPref)); }, has: () => Object.keys(modelPref).length > 0 },
    model: { get: () => localStorage.getItem(GEM_MODEL_KEY) || "", set: (v) => (v ? localStorage.setItem(GEM_MODEL_KEY, v) : localStorage.removeItem(GEM_MODEL_KEY)), has: () => !!localStorage.getItem(GEM_MODEL_KEY) },
    ghToken: { get: () => localStorage.getItem(TOKEN_KEY) || "", set: (v) => (v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY)), has: () => !!localStorage.getItem(TOKEN_KEY) },
    gemKey: { get: () => localStorage.getItem(GEM_KEY) || "", set: (v) => (v ? localStorage.setItem(GEM_KEY, v) : localStorage.removeItem(GEM_KEY)), has: () => !!localStorage.getItem(GEM_KEY) },
  };
  function shareSetting(k) {
    setU[k] = Date.now();
    localStorage.setItem(SET_U_KEY, JSON.stringify(setU));
    if (server) api("setting", { k, v: SETTINGS[k].get(), u: setU[k] }).then(() => sentOk("setting:" + k)).catch((e) => sendFailed("setting:" + k, e));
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
      // Silinen günler: sunucudaki ve bu cihazdaki izlerin yenisi geçerli
      const gone = { ...asObj(d.caldel) };
      for (const [k, u] of Object.entries(calGone)) gone[k] = Math.max(gone[k] || 0, u);
      // Gönderilememiş günler: bu cihazdaki hali geçerli (silinmişse silinmiş kalsın)
      for (const key of retryQ) if (key.startsWith("calday:")) { const k = key.slice(7); if (cal[k]) sc[k] = cal[k]; else delete sc[k]; }
      for (const [k, v] of Object.entries(cal)) {
        if (!sc[k] && gone[k] >= (v.u || 0)) continue; // başka cihazda silinmiş: geri yükleme
        if (!sc[k] || (sc[k].u || 0) < (v.u || 0)) { sc[k] = v; api("calday", { date: k, day: v }).catch(() => {}); }
      }
      cal = sc;
      calGone = Object.fromEntries(Object.entries(gone).filter(([k]) => !cal[k]));
      const st = d.threads || {};
      threadGone = { ...asObj(d.threaddel), ...threadGone };
      for (const id of Object.keys(threadGone)) {
        if (st[id]) push("threaddel", { id }, "threaddel:" + id); // silme sunucuya ulaşmamış
        delete st[id]; delete threads[id];
      }
      if (!Object.keys(st).length) { const mt = migrateChats(d.chats); if (mt && !threadGone[mt.id]) { st[mt.id] = mt; api("thread", { thread: mt }).catch(() => {}); } }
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
      if (d.usage && typeof d.usage === "object") { usage = { ...usage, ...d.usage }; localStorage.setItem(USAGE_KEY, JSON.stringify(usage)); }
      keepLocal();
      retryNow();
    } catch (e) {
      // Bağlantı hatası (TypeError) sunucunun olmadığı anlamına gelmez: durum değişmesin, sonra tekrar denenir
      if (!(e instanceof TypeError)) server = false;
      else if (server) { syncErr = e.message; }
    }
    rerenderKeep();
  }
  // Yazılmakta olan metinleri kaybetmeden ekranı yenile
  function rerenderKeep() {
    const ids = ["calText", "chatText-food", "chatText-genel", "mIntake", "mExtra", "aiEdit", "gemToken"];
    const vals = Object.fromEntries(ids.map((i) => [i, $("#" + i)?.value]));
    const y = window.scrollY;
    if (view !== "edit") renderAll(); else renderTabs();
    renderUsage();
    for (const [i, v] of Object.entries(vals)) if (v != null && $("#" + i)) $("#" + i).value = v;
    window.scrollTo(0, y);
  }
  // Sekmeye/uygulamaya geri dönünce sunucudan yenile (diğer cihazda yazılanlar gelsin)
  let lastSync = Date.now();
  function resync() {
    if (Date.now() - lastSync < 4000 || busy.food || busy.genel || busy.edit) return;
    lastSync = Date.now();
    syncLoad().then(resumeChats);
  }
  const imgURL = (x) => (x.startsWith("data:") ? x : "api.php?a=img&id=" + x);
  function renderSync() {
    const el = $("#syncNote");
    if (!el) return;
    el.className = "sync-note small " + (syncErr ? "bad" : "muted");
    const net = /fetch|network|load failed|internet/i.test(syncErr);
    if (syncErr) {
      el.innerHTML = `${net ? "Bağlantı koptuğu için sunucuya gönderilemedi" : "Sunucuya kaydedilemedi: " + esc(syncErr)}. Kayıtların bu cihazda duruyor, bağlantı gelince kendiliğinden gönderilecek. <button class="linkbtn" data-sync-retry>Şimdi dene</button>`;
      return;
    }
    el.textContent = server === false ? "Sunucu yok: kayıtlar sadece bu cihazda." : "";
  }

  // ---------- Gemini ----------
  const SYS = `Sen bir beslenme ve kalori hesaplama asistanısın. Kullanıcı gün içinde ne yediğini/içtiğini ya da ne yaptığını (spor, yürüyüş, adım) kısa notlarla, parça parça yazar. Sana YENİ notu ve o günün önceki kayıtlarını veririm.
Görevin yeni notu kalemlere ayırmak:
1) Yediği/içtiği her şey ayrı kalem: name (miktarıyla, ör. "2 haşlanmış yumurta"), kcal, protein. Türkiye'deki tipik porsiyonlara göre makul tahmin; miktar yoksa orta porsiyon. Yağ, şeker, sos gibi gizli kalorileri unutma.
2) Hareketler ayrı kalem: name, kcal = kullanıcının kilosuna göre MET mantığıyla SADECE EK yakım (dinlenme metabolizması ayrıca hesaplanıyor, ekleme).
3) Notta günün TOPLAM adım sayısı geçiyorsa ("adımım 11.000 oldu", "bugün 9000 adım") onu {"name":"Günlük adım (N)","kcal":...,"steps":N} olarak yaz: bu, günün önceki adım kaydının yerine geçer. Yürüyüş bandı kayıtlarını adımdan DÜŞME: kullanıcı bantta telefon taşımıyor, günlük adım bant dışıdır. Sadece dışarıda yapılıp ayrıca yazılmış yürüyüşler varsa (telefon onları da saydığı için) o yürüyüşlerin payını adım kalorisinden düş, iki kere sayma.
4) Kalemleri notta yazıldığı SIRAYLA ver, sırayı değiştirme (ör. "yumurtalı ekmek, latte" → önce yumurtalı ekmek, sonra latte). Notta saat geçerse yok say, kalem adına yazma.
5) Önceki kayıtlarda zaten yazılmış bir şeyi tekrar yazıyorsa ve aynı şey olduğu açıksa tekrar sayma, note'ta belirt.
6) Not yemek ya da hareket içermiyorsa (soru, sohbet) diziler boş kalsın; note'ta kısaca "Bunu Sohbet'e sorabilirsin" de.
note: en fazla 1 kısa cümle (gerekmiyorsa boş).
Sadece şu JSON'u döndür:
{"foods":[{"name":"...","kcal":0,"protein":0}],"activities":[{"name":"...","kcal":0}],"note":""}`;

  const gemModels = () => { const m = localStorage.getItem(GEM_MODEL_KEY); return m ? [m, ...GEM_MODELS.filter((x) => x !== m)] : GEM_MODELS; };
  // parts: tek kullanıcı mesajı; ya da contents: [{role, parts}] (sohbet)
  // ---------- Kota ----------
  // Google kalan kotayı API ile vermiyor: istekleri kendimiz sayıyoruz (sunucuda, tüm cihazlar toplam);
  // limit sayısını kota dolunca Google'ın hata mesajından öğreniyoruz. Günlük kota Pasifik saatiyle gece yarısı sıfırlanır.
  const USAGE_KEY = "fitness-usage";
  let usage = readJSON(USAGE_KEY) || {};
  const ptDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  function resetAt() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", second: "numeric", hour12: false }).formatToParts(new Date()).map((x) => [x.type, +x.value]));
    const left = ((24 - (parts.hour % 24)) * 3600 - parts.minute * 60 - parts.second) * 1000;
    return new Date(Date.now() + left);
  }
  const resetText = () => resetAt().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const shortModel = (m) => {
    const base = /lite/.test(m) ? "Flash-Lite" : /pro/.test(m) ? "Pro" : /flash/.test(m) ? "Flash" : m;
    const ver = (m.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1];
    return base === m ? m : ver ? `${base} ${ver}` : base;
  };
  function countUse(model, { inc = true, limit = 0, full = false } = {}) {
    const d = ptDay();
    const e = ((usage[d] ||= {})[model] ||= { n: 0 });
    if (inc) { e.n++; delete e.full; } // başarılı cevap: dolu değil
    if (limit) e.limit = limit;
    if (full) e.full = Date.now();
    localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
    renderUsage();
    if (server) api("usage", { day: d, model, inc: inc ? 1 : 0, limit: limit || null, full }).then((j) => { if (j.day) { usage[d] = j.day; renderUsage(); } }).catch(() => {});
  }
  function renderUsage() {
    refreshModelSelects();
    const box = $("#usageBox");
    if (!box) return;
    const day = usage[ptDay()] || {};
    const models = [...new Set([...selectableModels(), ...Object.keys(day).filter((k) => day[k].n || day[k].full)])];
    box.innerHTML = `<table class="usage-table">
      <tr><th>Model</th><th>Bugün</th><th>Günlük limit</th></tr>
      ${models.map((m) => { const e = day[m] || { n: 0 }; return `<tr class="${e.full ? "full" : ""}"><td>${esc(shortModel(m))}${/latest/.test(m) ? " <small class=\"muted\">(takma ad, eski sayım)</small>" : ""} <small class="muted">${esc(m)}</small></td><td>${e.n}</td><td>${(() => { const lim = e.limit || knownLimit(m); return e.full ? `<b class="bad">doldu</b>${lim ? ` <small class="muted">limit ${lim}</small>` : ""}` : lim === 0 ? "<span class=\"muted\">ücretsiz katmanda yok</span>" : lim ? `${lim} <small class="muted">(kalan ~${Math.max(0, lim - e.n)})</small>` : "<span class=\"muted\">bilinmiyor</span>"; })()}</td></tr>`; }).join("")}
    </table>
    <p class="muted small" style="margin:8px 0 0">Kota Türkiye saatiyle <b>${resetText()}</b>'de yenilenir. Limitler AI Studio'daki ücretsiz katman değerleri; Google değiştirirse ilk kota hatasında güncellenir. Sayım sadece bu sitenin isteklerini kapsar. Kesin rakamlar için <a href="https://aistudio.google.com/usage" target="_blank" rel="noopener">AI Studio → Kullanım</a>.</p>`;
  }
  // Google'ın kota hatasından: günlük mü dakikalık mı, limit kaç, kaç sn sonra
  function quotaInfo(j) {
    const det = j?.error?.details || [];
    const v = det.flatMap((x) => x.violations || []);
    const ids = v.map((x) => x.quotaId || "").join(" ");
    const daily = /PerDay/i.test(ids);
    const perMinute = !daily && /PerMinute/i.test(ids);
    const limit = +((v.find((x) => /PerDay/i.test(x.quotaId || "")) || {}).quotaValue || 0);
    const rd = (det.find((x) => x.retryDelay) || {}).retryDelay || "";
    return { daily, perMinute, limit, retry: parseFloat(rd) || 0 };
  }
  let lastNote = ""; // yedek modele geçildiyse kullanıcıya gösterilecek not
  let lastModel = "";

  // Mevcut modeller (günde bir kere Google'dan) ve deneme sırası
  const MODELS_CACHE = "fitness-gem-models";
  async function modelIds() {
    const c = readJSON(MODELS_CACHE);
    if (c && c.day === ptDay() && Array.isArray(c.ids) && c.ids.length) return c.ids;
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": gemKey() } });
      if (!r.ok) return [];
      const j = await r.json();
      const ids = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace("models/", ""));
      localStorage.setItem(MODELS_CACHE, JSON.stringify({ day: ptDay(), ids }));
      return ids;
    } catch { return []; }
  }
  const verOf = (id) => parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)-/) || [])[1] || 0);
  // Flash'ların her sürümünün ayrı günlük kotası var: önce Flash'lar (yeniden eskiye), sonra Flash-Lite'lar.
  // liteFirst: öncelikli olmayan işler (Ne yesem?, Sohbet) önce Flash-Lite ile; Flash kotası kalori hesabına kalsın.
  // Bölüm başına model seçimi: entry (kalori hesabı), food (Ne yesem?), genel (Sohbet), edit (Gemini ile değiştir)
  const MODEL_PREF_KEY = "fitness-model-pref";
  let modelPref = readJSON(MODEL_PREF_KEY) || {};
  const TASK_LITE = { entry: false, food: true, genel: true, edit: false };
  // Bilinen ücretsiz günlük limitler (AI Studio, Aralık 2026). Kota hatasından öğrenilen sayı bunun önüne geçer.
  function knownLimit(id) {
    if (/pro/.test(id)) return 0;
    if (/flash-lite/.test(id)) return id === "gemini-flash-lite-latest" || verOf(id) >= 3 ? 500 : 20;
    if (/flash/.test(id)) return 20;
    return null;
  }
  function quotaText(id) {
    const e = (usage[ptDay()] || {})[id] || { n: 0 };
    const lim = e.limit || knownLimit(id);
    if (lim === 0) return "ücretsiz katmanda yok";
    if (e.full) return `bugün ${e.n}/${lim ?? "?"} · doldu`;
    return `bugün ${e.n}/${lim ?? "?"}`;
  }
  function selectableModels() {
    const ids = readJSON(MODELS_CACHE)?.ids || [];
    const pick = (re) => ids.filter((i) => re.test(i)).sort((a, b) => verOf(b) - verOf(a));
    const list = [...pick(/^gemini-\d+(\.\d+)?-flash$/), ...pick(/^gemini-\d+(\.\d+)?-flash-lite$/)]; // Pro ücretsiz katmanda yok: listede değil
    return list.length ? list : ["gemini-flash-latest", "gemini-flash-lite-latest"];
  }
  function modelSelectHTML(task) {
    if (!gemKey()) return "";
    const cur = modelPref[task] && !/pro/.test(modelPref[task]) ? modelPref[task] : "";
    const list = selectableModels();
    if (cur && !list.includes(cur)) list.unshift(cur);
    // Otomatikte şu an ilk denenecek model (bugün dolanlar atlanır)
    const day = usage[ptDay()] || {};
    const flashes = list.filter((i) => !/lite/.test(i)), lites = list.filter((i) => /lite/.test(i));
    const order = TASK_LITE[task] ? [...lites, ...flashes] : [...flashes, ...lites];
    const next = order.find((i) => !day[i]?.full) || order[0];
    const auto = next ? `Otomatik → ${shortModel(next)} · ${quotaText(next)}` : "Otomatik";
    return `<label class="model-row"><span>Model</span>
      <select data-model-for="${task}">
        <option value="">${auto}</option>
        ${list.map((id) => `<option value="${esc(id)}" ${id === cur ? "selected" : ""}>${esc(shortModel(id))} · ${esc(quotaText(id))}</option>`).join("")}
      </select></label>`;
  }
  // Seçicilerdeki kota yazılarını yenile (seçim korunur)
  function refreshModelSelects() {
    document.querySelectorAll("select[data-model-for]").forEach((sel) => {
      const wrap = document.createElement("div");
      wrap.innerHTML = modelSelectHTML(sel.dataset.modelFor);
      const fresh = wrap.querySelector("select");
      if (fresh) sel.innerHTML = fresh.innerHTML;
    });
  }
  document.addEventListener("change", (ev) => {
    const task = ev.target.dataset?.modelFor;
    if (!task) return;
    if (ev.target.value) modelPref[task] = ev.target.value; else delete modelPref[task];
    localStorage.setItem(MODEL_PREF_KEY, JSON.stringify(modelPref));
    shareSetting("models");
  });

  // Takma ad (…-latest) ile istenince Google cevapta gerçek modeli yazar (modelVersion): sayacı ona yaz
  function resolveModel(requested, version) {
    if (!/latest/.test(requested) || !version) return requested;
    const v = String(version).replace(/^models\//, "");
    const ids = readJSON(MODELS_CACHE)?.ids || [];
    const hit = ids.filter((i) => v === i || v.startsWith(i + "-")).sort((a, b) => b.length - a.length)[0];
    return hit || (/^gemini-[\w.-]+$/.test(v) ? v.replace(/-(\d{3}|preview.*|exp.*)$/, "") : requested);
  }

  async function modelChain(liteFirst, task) {
    const ids = await modelIds();
    const pick = (re) => ids.filter((i) => re.test(i)).sort((a, b) => verOf(b) - verOf(a));
    const flashes = [...pick(/^gemini-\d+(\.\d+)?-flash$/), "gemini-flash-latest"];
    const lites = [...pick(/^gemini-\d+(\.\d+)?-flash-lite$/), "gemini-flash-lite-latest"];
    const chosen = task && modelPref[task] && !/pro/.test(modelPref[task]) ? modelPref[task] : "";
    const chain = [...new Set([...(chosen ? [chosen] : []), ...(liteFirst ? [...lites, ...flashes] : [...flashes, ...lites]), ...GEM_MODELS])];
    const day = usage[ptDay()] || {};
    const open = chain.filter((m) => !day[m]?.full); // bugün dolduğu bilinenleri atla
    return open.length ? open : chain;
  }

  // Soruyu sunucu sorar: sayfa kapansa da sürer, cevap orada bekler. Aynı iş numarasıyla tekrar sorulunca hazır cevap gelir.
  // null dönerse (sunucu ulaşamadı, iş yarıda kesildi) tarayıcı kendisi sorar.
  const sleep = (t) => new Promise((res) => setTimeout(res, t));
  async function askServer(job, models, body) {
    const small = new Blob([JSON.stringify(body)]).size < 55000; // küçük istek, sayfa hemen kapansa da gider
    let r = null, miss = 0;
    try { r = await api("ask", { job, models, body }, small ? { keepalive: true } : {}); } catch { /* bağlantı koptu: iş sunucuda sürüyor olabilir, sor */ }
    for (let i = 0; i < 120; i++) {
      if (r?.s === "done" || r?.s === "err") return r.fallback ? null : r;
      if (i && (r?.s === "none" || r?.s === "dead")) return null;
      await sleep(i ? 2500 : 400);
      try { r = await api("job&id=" + job); miss = 0; } catch { r = null; if (++miss >= 6) return null; }
    }
    return null;
  }
  let lastAt = 0; // son cevabın hazır olduğu an (iki cihaz aynı cevabı alırsa aynı zamanla kaydedilir)

  async function gemini(sys, parts, temperature = 0.2, contents = null, json = true, liteFirst = false, task = "", job = "") {
    let lastErr = null;
    const full = [];
    const busy = []; // o an yoğun (503 vb.) olan modeller
    lastNote = "";
    const models = await modelChain(liteFirst, task);
    const body = {
      systemInstruction: { parts: [{ text: sys }] },
      contents: contents || [{ role: "user", parts }],
      generationConfig: json ? { responseMimeType: "application/json", temperature } : { temperature },
    };
    const finish = (model, j, count, at) => {
      const used = resolveModel(model, j.modelVersion);
      if (count) countUse(used);
      lastModel = used;
      lastAt = at;
      lastNote = full.length ? `${shortModel(full[0])} kotası doldu, ${shortModel(model)} ile cevaplandı.`
        : busy.length ? `${shortModel(busy[0])} şu an çok yoğundu, ${shortModel(model)} ile cevaplandı.` : "";
      const out = (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || "").join("");
      if (!json) { if (!out.trim()) throw new Error("Boş cevap geldi, tekrar dene"); return out; }
      return JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    };
    const fail = () => {
      if (lastErr?.quota) return new Error(lastErr.daily
        ? `Bugünkü ücretsiz Gemini kotası doldu (denenen: ${[...new Set(full.map(shortModel))].join(", ")}). Türkiye saatiyle ${resetText()}'de yenilenir`
        : "Dakikalık istek limiti doldu, 1 dakika sonra tekrar dene");
      if (busy.length) return new Error("Gemini modellerinin hepsi şu an çok yoğun (Google tarafında geçici bir durum), birkaç dakika sonra tekrar dene");
      return lastErr || new Error("Gemini'ye ulaşılamadı");
    };
    if (server && job) {
      const r = await askServer(job, models, body);
      if (r) {
        for (const e of r.log || []) {
          if (e.s === 429) {
            const q = quotaInfo(e.j);
            if (!r.seen) countUse(e.m, { inc: false, limit: q.limit, full: q.daily });
            full.push(e.m);
            lastErr = Object.assign(new Error("quota"), { quota: true, daily: q.daily });
          } else if (e.s >= 500) busy.push(e.m);
          else lastErr = new Error("Model bulunamadı");
        }
        if (r.s === "done") return finish(r.m, r.j, !r.seen, r.at);
        throw fail();
      }
    }
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        let r;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": gemKey() },
          body: JSON.stringify(body),
          });
        } catch {
          // Bağlantı koptu: bir kez daha dene, olmazsa sıradaki modele geç
          if (attempt === 0) { await new Promise((res) => setTimeout(res, 1500)); continue; }
          lastErr = new Error("Gemini'ye ulaşılamadı, internet bağlantını kontrol et");
          break;
        }
        if (r.status === 404) { lastErr = new Error("Model bulunamadı"); break; }
        const j = await r.json().catch(() => ({}));
        if (r.status === 429) {
          const q = quotaInfo(j);
          // Dakikalık limit: kısa bir bekleyip aynı modelle bir kez daha dene
          if (!q.daily && attempt === 0 && q.retry > 0 && q.retry <= 20) { await new Promise((res) => setTimeout(res, q.retry * 1000 + 300)); continue; }
          countUse(model, { inc: false, limit: q.limit, full: q.daily });
          full.push(model);
          lastErr = Object.assign(new Error(q.daily ? "daily" : "minute"), { quota: true, daily: q.daily });
          break; // sıradaki (yedek) modele geç
        }
        if (r.status >= 500) {
          // Model o an çok yoğun ("high demand") ya da geçici hata: kısa bekleyip bir kez daha dene, olmazsa yedek modele geç
          if (attempt === 0) { await new Promise((res) => setTimeout(res, 2000)); continue; }
          busy.push(model);
          lastErr = Object.assign(new Error("busy"), { busy: true });
          break;
        }
        if (!r.ok) {
          const m = j.error?.message || "";
          if (r.status === 400 && /api key/i.test(m)) throw new Error("Anahtar geçersiz");
          if (r.status === 403) throw new Error("Anahtarın izni yok");
          if (r.status === 413) throw new Error("Görsel çok büyük");
          throw new Error(m || "Gemini hatası " + r.status);
        }
        return finish(model, j, true, Date.now());
      }
    }
    throw fail();
  }
  const profileLine = () => `Profil: ${profile.sex === "e" ? "Erkek" : "Kadın"}, ${profile.age} yaş, ${profile.height} cm, ${profile.weight} kg. Hiç hareket etmeden günlük yakımı ~${fmt(baseBurn(profile))} kcal.`;
  function askEntry(k, text, skipId, job) {
    const prev = (cal[k]?.entries || []).filter((e) => e.id !== skipId).map((e) => `- ${e.text} → ${[...e.foods.map((f) => `${f.name} ${f.kcal} kcal`), ...e.acts.map((a) => `${a.name} −${a.kcal} kcal`)].join(", ") || "kalem yok"}`).join("\n");
    return gemini(SYS, [{ text: `${profileLine()}\nTarih: ${longDate(k)}. Şu an saat: ${hhmmNow()}.\n\nO günün önceki kayıtları:\n${prev || "(henüz yok)"}${isSkipped(k) ? "\n\nKullanıcı bu gün ağırlık antrenmanı YAPMADIĞINI işaretledi: ağırlık antrenmanı ya da ağırlık hareketi kalemi ekleme, notta geçiyorsa note'ta \"Bu gün yapmadım olarak işaretli\" de. Yürüyüş, bant ve adım normal eklenir." : ""}\n\nYENİ NOT:\n${text}` }], 0.2, null, true, false, "entry", job); // kalori hesabı: en iyi model (önce Flash)
  }
  const hhmmNow = () => new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

  // ---------- Sohbetler ----------
  // Her tür ("food": Ne yesem?, "genel": Sohbet) için kesintisiz tek bir konuşma; mesajlar tarihli saklanır.
  // "Yeni sohbet" hafızayı sıfırlar: yeni konuşma başlar, eskiler Geçmiş'te kalır.
  const KINDS = {
    food: { title: "Ne yesem?", mode: "ask" },
    genel: { title: "Sohbet", mode: "genel" },
    edit: { title: "Gemini ile değiştir", mode: "edit" },
  };
  const MEMORY = 40; // Gemini'ye giden son mesaj sayısı
  const MEALS = ["Kahvaltı", "Öğle", "Akşam", "Ara öğün"];
  const mealNow = () => { const h = new Date().getHours(); return h < 11 ? "Kahvaltı" : h < 16 ? "Öğle" : h < 22 ? "Akşam" : "Ara öğün"; };
  let askMeal = mealNow();
  const pend = { food: [], genel: [], edit: [] };       // eklenmiş, henüz gönderilmemiş görseller: [{ mime, data, url }]
  const busy = { food: false, genel: false, edit: false };
  const showAll = { food: false, genel: false, edit: false };
  const histOpen = { food: false, genel: false, edit: false };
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

  const SYS_FOOD = `Sen kilo vermeye çalışan, ağırlık antrenmanı yapan birine yemek seçiminde yardım eden bir beslenme asistanısın. Kullanıcıyla günlerce süren tek bir sohbet içindesin: her mesajın başındaki [tarih saat] sadece sana bilgidir, cevabına ASLA yazma; önceki mesajları hatırla. Hangi öğün olduğunu saatten anla. Her gün yeni bir kalori bütçesi başlar. Kullanıcı Türkçe yazar; bazen menü, market rafı, yemek uygulaması ya da tabak ekran görüntüsü/fotoğrafı yollar.
Kurallar:
- Kullanıcı genelde doğrudan sorar: "bu mu bu mu?", "şunu yiyebilir miyim?". Görseldeki ya da yazılan HER seçeneği ayrı değerlendir: kalorisi, proteini, net kararı ve kısa sebebi. Seçenek yoksa Türkiye'de kolay bulunan 3-4 öneri sen üret.
- answer: ilk cümlede net seçimi söyle ("X'i ye, Y'yi yeme."), sonra en fazla 1-2 cümle.
- Her seçenek için NE KADAR yemesi gerektiğini somut ölç: "1 tabak (~250 g)", "yarım kase", "1 kepçe", "2 ince dilim ekmek", "1 avuç" gibi. Garnitür, ekmek, yoğurt, salata, içecek dahil öğünün tamamını yaz.
- Kalori açığı hedefini ve O GÜNÜN kalan bütçesini gözet; aynı gün içinde "şunu yedim" dediklerini bütçeden düş. Proteini yüksek, doyurucu, yağı/şekeri makul olanı öne çıkar. Bütçeyi aşacak ya da hedefe açıkça zarar verecek seçeneğe net "yeme" de ve nedenini kalorisiyle söyle; makulse porsiyonu küçülterek "az ye" de.
- Seçenekleri en iyiden kötüye sırala. verdict sadece şunlardan biri: "en iyi", "olur", "az ye", "yeme".
- Takip sorusunda (ör. "peki pilavı hiç yemesem?", "tatlı yiyebilir miyim?") seçenek listesi gerekmiyorsa options boş olabilir; answer'da net cevap ver (en fazla 5-6 cümle).
- Kalori ve protein tahminleri Türkiye'deki tipik porsiyonlara göre makul olsun.
- Önceki günler hakkında bilgi işe yarıyorsa kısaca değin (ör. "dün açık iyiydi", "dün tatlı yemiştin, bugün biraz dikkat"). Her mesajda tekrar etme, suçlayıcı olma.
Sadece şu JSON'u döndür:
{"answer":"net cevap","options":[{"name":"...","portion":"...","kcal":0,"protein":0,"verdict":"en iyi","why":"kısa sebep"}],"tip":"kısa ek öneri (yoksa boş)"}`;

  const SYS_GENEL = `Sen kullanıcının kişisel asistanısın; her konuda sohbet edebilirsin (spor, sağlık, beslenme, günlük hayat, ders, teknoloji, ne olursa). Kullanıcıyla günlerce süren tek bir sohbet içindesin: her mesajın başındaki [tarih saat] sadece sana bilgidir, cevabına ASLA yazma; önceki mesajları hatırla.
- Türkçe, samimi ve net konuş. Gerektiği kadar uzun yaz; kısa soruya kısa cevap ver.
- Biçim: düz metin; gerekirse **kalın** ve "- " ile başlayan maddeler kullan. Başlık (#) ve tablo kullanma.
- Spor/sağlık sorularında kullanıcının bilgilerini (aşağıda) dikkate al. Dizinden rahatsız; dizi zorlamayan öneriler ver.
- Ağrı, sakatlık, ilaç gibi konularda genel ve güvenli bilgi ver; teşhis koyma. Ağrı şiddetliyse, şişlik/kilitlenme/basamayacak durum varsa ya da birkaç günde geçmiyorsa doktora veya fizyoterapiste gitmesini açıkça söyle; acil belirtileri belirt.
- Yemek sorularında ("bu mu bu mu?", "şunu yiyebilir miyim?", menü/raf fotoğrafı): ilk cümlede net seçimi söyle ("X'i ye, Y'yi yeme."). Sonra her seçenek için bir madde: **ad** — yaklaşık kalori ve protein, karar (ye / az ye / yeme) ve kısa sebep; yenecekse NE KADAR (1 tabak ~250 g, yarım kase, 2 ince dilim ekmek gibi). Bugünün kalan kalori bütçesini (aşağıda) ve aynı gün sohbette "şunu yedim" dediklerini hesaba kat. Bütçeyi aşacak ya da hedefe açıkça zarar verecek seçeneğe net "yeme" de. Türkiye'deki tipik porsiyonlara göre tahmin et.`;

  function budgetInfo(k = calDate) {
    const goal = +profile.goal || 500;
    const r = cal[k];
    const target = (r ? r.burn : baseBurn(profile)) - goal; // o gün gerçekten yaktığına göre: hareket eklendikçe artar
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
  const todayWorkout = () => { if (weekOffset !== 0) return ""; const w = weekPlan()[todayIdx]; return w.rest ? "off günü (dinlenme)" : isSkipped(iso(today)) ? `yapmadı (programda ${w.title} vardı)` : w.title; };
  const SYS_EDIT = `Sen kullanıcının kişisel antrenman koçusun ve antrenman programını onunla konuşarak düzenliyorsun. Türkçe, samimi ve net konuş. Kullanıcının dizi sakat: dizi zorlayan hareketleri (squat, lunge, leg press, zıplama, koşu vb.) önerme; dize dost alternatifler ver.
Davranış:
- Kullanıcı soru sorar, fikir ya da görüş isterse ("şöyle yapsam mantıklı mı?", "push pull mu yapsam?"): dürüst görüşünü söyle, artısını eksisini kısaca anlat, gerekiyorsa daha iyi bir öneri sun (gün gün hangi hareketler, set x tekrar). Bu durumda programı DEĞİŞTİRME: "program" alanı null olsun. Cevabın sonunda "Bunu uygulayayım mı?" diye sor.
- Kullanıcı açıkça uygulamanı isterse ("tamam yap", "uygula", "olur bunu yapalım", "değiştir") ya da doğrudan net bir değişiklik talimatı verirse ("Salı dips yerine X koy"): konuşulan değişikliği uygula ve programın TAMAMINI yeni haliyle "program" alanına yaz.
Program şablonu (program yazarken birebir uy):
- İlk satırlar: "SABAH: ...", "AKŞAM: ...", "SONRA: ...", "OFF: Gün". Kullanıcı istemedikçe koru.
- Gün satırı: "# Pazartesi, Perşembe: Başlık". Gün adları Türkçe tam (Pazartesi, Salı, Çarşamba, Perşembe, Cuma, Cumartesi, Pazar); bir gün bir kere geçer. Yazılmayan günler off sayılır.
- Hareket satırı: "Türkçe ad | English name | 4x10–12 | Kısa, sade Türkçe açıklama". Set x tekrar örnekleri: 3x12, 4x10–12, 3x30–45 sn.
- İngilizce ad mümkünse aşağıdaki görseli olan hareket adlarından biri olsun.
- Kullanıcının istemediği hiçbir şeyi değiştirme.
- Yeni eklediğin her hareket için targets içine çalışan bölgeyi ve nerede yanma hissetmesi gerektiğini yaz.
reply: kullanıcıya cevabın (gerekirse "- " maddeler ve **kalın** kullan; başlık kullanma). Program uyguladıysan reply'de kısaca ne değiştiğini söyle.
Sadece şu JSON'u döndür:
{"reply":"...","program":null,"targets":{"english name küçük harf":{"m":"Çalışan bölge","f":"Nerede yanmalı","w":"Başka yerde hissederse"}}}`;

  function sysFor(kind) {
    if (kind === "edit") {
      const names = EX_INDEX.map((e) => e[1]).join("; ");
      return `${SYS_EDIT}

Kullanıcı: ${profileOk() ? profileLine() : "(profil girilmemiş)"} Kilo veriyor.
Şu anki program (önizlemedeki hali):
${$("#progText")?.value || stored.text}

Görseli olan İngilizce hareket adları:
${names}`;
    }
    const k = iso(today);
    const b = budgetInfo(k);
    const r = cal[k];
    const now = new Date().toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    const pd = pastDays(k);
    if (kind === "food") return `${SYS_FOOD}

Bağlam:
${profileLine()}
Günlük kalori açığı hedefi: ${b.goal} kcal. Bugün şu ana kadar yaktığına göre yiyebileceği toplam: ${fmt(b.target)} kcal (adım, yürüyüş, antrenman ekledikçe artar).
Şu an: ${now}. Bugünkü antrenman: ${todayWorkout() || "bilinmiyor"}.
${r ? `Bugünün kaydı (yazdığı sırayla): ${(r.entries || []).map((e) => `${e.foods.map((f) => f.name).join(", ") || e.text}`).join("; ") || r.foods.map((f) => f.name).join(", ")}. Toplam ${fmt(r.intake)} kcal yemiş, kalan bütçe ~${fmt(b.target - r.intake)} kcal.` : "Bugün için kayıt yok; sohbette yediğini söylediklerini hesaba kat."}
${pd ? `Önceki günlerin özeti:\n${pd}` : "Önceki günlerden kayıt yok."}`;
    const keepW = weekOffset; weekOffset = 0; // bu haftanın gerçek sırası (off günü ve "yapmadım" kaydırması dahil)
    const days = weekPlan().map((w, i) => `${DAY_NAMES[i]}: ${w.rest ? "off" : isSkipped(iso(dateFor(i))) ? `yapılmadı (${w.title})` : w.title}`).join("; ");
    weekOffset = keepW;
    return `${SYS_GENEL}

Kullanıcı hakkında:
${profileOk() ? profileLine() : "(profil girilmemiş)"}
Kilo veriyor; günlük kalori açığı hedefi ${b.goal} kcal. Haftalık program: ${days}. Sabah ve antrenman sonrası eğimli yürüyüş yapıyor.
Şu an: ${now}. Bugünkü antrenman: ${todayWorkout() || "bilinmiyor"}.
Bugün şu ana kadar yaktığına göre yiyebileceği toplam: ${fmt(b.target)} kcal (adım, yürüyüş, antrenman ekledikçe artar). ${r ? `Bugün kayıtlı: ${(r.entries || []).map((e) => `${e.foods.map((f) => f.name).join(", ") || e.text}`).join("; ") || r.foods.map((f) => f.name).join(", ")} — toplam ${fmt(r.intake)} kcal; kalan bütçe ~${fmt(b.target - r.intake)} kcal.` : "Bugün için kalori kaydı yok."}
${pd ? `Son günlerin beslenme özeti:\n${pd}` : ""}`;
  }

  // Kayıtlı görseli Gemini'ye göndermek için base64'e çevir
  async function imgB64(x) {
    if (x.startsWith("data:")) return x.split(",")[1];
    const b = await fetch(imgURL(x)).then((r) => { if (!r.ok) throw new Error("görsel"); return r.blob(); });
    return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.readAsDataURL(b); });
  }
  const stamp = (ts) => new Date(ts).toLocaleString("tr-TR", { day: "numeric", month: "short", weekday: "short", hour: "2-digit", minute: "2-digit" });
  // Gemini, mesajların başındaki [2 Oca Cumartesi 11:29] damgasını bazen cevabına kopyalar: temizle
  const noStamp = (s) => String(s || "").replace(/^(\s*\[\d{1,2} [^\]\n]{2,40}?\d{1,2}[:.]\d{2}[^\]\n]{0,20}\]\s*)+/, "").trim();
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
        contents.push({ role: "model", parts: [{ text: m.d ? JSON.stringify(m.d) : noStamp(m.x) }] });
      }
    }
    return contents;
  }
  async function sendMsg(kind, text) {
    const t = activeThread(kind, true);
    const pending = pend[kind];
    let ids = pending.map((im) => im.url);
    if (server) ids = await Promise.all(pending.map((im) => api("img", { data: im.data }).then((r) => r.id)));
    t.msgs.push({ r: "u", t: text, imgs: ids, ts: Date.now() });
    pend[kind] = [];
    saveThread(t.id);
    rerenderChat(kind, true);
    await answerThread(kind, t);
  }
  // Cevap bekleyen son soru ve sunucudaki iş numarası
  const openAsk = (t) => { const m = t.msgs[t.msgs.length - 1]; return m && m.r === "u" ? m : null; };
  const askJob = (t, q) => `c-${t.id}-${q.ts}`;
  const ASK_FAILED_KEY = "fitness-ask-failed"; // cevabı alınamayanlar: sayfa her açıldığında kendiliğinden yeniden sorulmasın
  const askFailed = new Set(readJSON(ASK_FAILED_KEY) || []);
  async function answerThread(kind, t) {
    const q = openAsk(t);
    if (!q) return;
    const job = askJob(t, q);
    busy[kind] = t.id;
    try {
      const contents = await chatContents(t.msgs);
      let m, r = null;
      if (kind === "food") {
        const d = await gemini(sysFor(kind), null, 0.4, contents, true, true, "food", job); // Ne yesem?: önce Flash-Lite, Flash hakkı kalori hesabına kalsın
        m = { r: "m", d: { answer: noStamp(d.answer), options: Array.isArray(d.options) ? d.options : [], tip: String(d.tip || "") }, model: lastModel, ts: lastAt };
      } else if (kind === "edit") {
        r = await gemini(sysFor(kind), null, 0.4, contents, true, false, "edit", job);
        m = { r: "m", x: noStamp(r.reply), model: lastModel, ts: lastAt };
      } else {
        const x = await gemini(sysFor(kind), null, 0.7, contents, false, true, "genel", job); // Sohbet: önce Flash-Lite
        m = { r: "m", x: noStamp(x), model: lastModel, ts: lastAt };
      }
      const live = threads[t.id]; // bu sırada eşitlenmiş ya da silinmiş olabilir
      if (!live || live.msgs.some((x) => x.r === "m" && x.ts > q.ts)) return; // cevap başka cihazdan gelmiş
      if (r?.program && String(r.program).trim()) {
        const res = parseProgram(String(r.program));
        if (res.errors.length) m.x += "\n\n(Önerdiğim program şablona uymadı, uygulanmadı. Tekrar \"uygula\" yazabilirsin.)";
        else { if (!$("#progText")) renderEdit(); applyProposal(String(r.program), r.targets); m.applied = 1; }
      }
      m.ts = Math.max(m.ts, q.ts + 1); // sunucu saati geride olsa da cevap sorunun altında kalsın
      live.msgs.push(m);
      saveThread(live.id);
    } catch (e) {
      askFailed.add(job);
      localStorage.setItem(ASK_FAILED_KEY, JSON.stringify([...askFailed].slice(-30)));
      throw e;
    }
  }
  const askError = (e) => "Cevap alınamadı: " + (e instanceof SyntaxError ? "Gemini'nin cevabı okunamadı, tekrar dene" : e.message) + ". Mesajın kaydedildi; tekrar sormak için yeniden gönder.";
  // Sayfa kapanınca yarım kalan sorular: cevap sunucuda hazırsa alınır, sürüyorsa beklenir, hiç sorulamadıysa yeniden sorulur
  function resumeChats() {
    if (!gemKey()) return;
    for (const t of Object.values(threads)) {
      const q = openAsk(t), kind = t.kind;
      if (!q || busy[kind] || Date.now() - q.ts > 6 * 36e5 || askFailed.has(askJob(t, q))) continue;
      busy[kind] = t.id;
      rerenderChat(kind);
      let err = null;
      answerThread(kind, t).catch((e) => { err = e; }).then(() => {
        busy[kind] = false;
        rerenderChat(kind, !err && active[kind] === t.id);
        if (err) chatMsg(kind, askError(err), "bad");
        resumeChats(); // aynı türde bekleyen başka sohbet varsa
      });
    }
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
  const VERD = { "en iyi": "best", olur: "ok", "az ye": "less", "kaçın": "avoid", yeme: "avoid" };
  function askResultHTML(r) {
    if (!r) return "";
    const opts = (r.options || []).map((o) => {
      const v = String(o.verdict || "").toLocaleLowerCase("tr-TR");
      return `<div class="opt ${VERD[v] || "ok"}">
        <div class="opt-top"><b>${esc(o.name)}</b><span class="verdict">${esc(o.verdict || "")}</span></div>
        ${o.portion && !/^[\s\-—–.]*$/.test(o.portion) && VERD[v] !== "avoid" ? `<div class="opt-portion">${icon("plate")} ${esc(o.portion)}</div>` : ""}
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
    if (!all.length && !busy[kind]) return "";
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
        : `<div class="msg ai">${m.d ? askResultHTML(m.d) : `<div class="ai-text">${textHTML(noStamp(m.x))}${m.applied ? `<div class="applied-tag">✓ Programa uygulandı · aşağıda kontrol et, Kaydet'e bas</div>` : ""}</div>`}<span class="msg-time">${hhmm(m.ts)}${m.model ? " · " + esc(shortModel(m.model)) : ""}</span></div>`;
    }
    if (busy[kind] === true || (t && busy[kind] === t.id)) html += `<div class="msg ai"><p class="cal-note typing">${icon("sparkle")} Gemini düşünüyor…</p></div>`;
    return html;
  }
  function threadRange(t) {
    if (!t.msgs.length) return "boş";
    const a = msgDay(t.msgs[0]), b = msgDay(t.msgs[t.msgs.length - 1]);
    const f = (d) => new Date(d + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
    return a === b ? f(a) : `${f(a)} – ${f(b)}`;
  }
  const threadTitle = (t) => { const m = t.msgs.find((x) => x.r === "u"); return m ? m.t || "Fotoğraf" : "Yeni sohbet"; };
  function histHTML(kind) {
    const list = threadsOf(kind).filter((t) => t.msgs.length); // boş sohbetler listelenmez
    if (!list.length) return `<p class="muted small hist-empty">Henüz konuşma yok.</p>`;
    const cur = activeThread(kind, false);
    return list.map((t) => `<div class="thread-row ${cur && t.id === cur.id ? "active" : ""}">
        <button class="thread-open" data-chat-open="${t.id}"><b>${esc(threadTitle(t))}</b><small>${esc(threadRange(t))} · ${t.msgs.filter((m) => m.r === "u").length} mesaj</small></button>
        <button class="icon-btn thread-del" data-chat-del="${t.id}" aria-label="Sohbeti sil">${icon("trash")}</button>
      </div>`).join("") + (list.length > 1 ? `<button class="linkbtn day-del" data-chat-delall="${kind}">Tüm geçmişi sil</button>` : "");
  }
  // Boş sohbet varsa onu kullanır, yoksa açar
  function newThread(kind) {
    let t = threadsOf(kind).find((x) => !x.msgs.length);
    if (!t) { t = { id: `${kind}-${Date.now().toString(36)}`, kind, created: Date.now(), msgs: [] }; threads[t.id] = t; }
    active[kind] = t.id; saveActive();
    saveThread(t.id);
    showAll[kind] = false;
  }
  function deleteThreads(kind, ids) {
    const cur = active[kind];
    for (const id of ids) {
      delete threads[id];
      threadGone[id] = Date.now();
      retryQ.delete("thread:" + id);
      push("threaddel", { id }, "threaddel:" + id);
    }
    if (ids.includes(cur)) newThread(kind);
  }

  // ---------- Sohbet kartı (iki tür için ortak) ----------
  function chatCardHTML(kind) {
    const page = kind === "genel"; // Sohbet sekmesi: tam ekran, yazma kutusu altta sabit
    const chat = chatHTML(kind);
    const tools = `<button class="btn sm-ghost" data-chat-hist="${kind}" aria-pressed="${histOpen[kind]}">${icon(histOpen[kind] ? "x" : "clock")} ${histOpen[kind] ? "Kapat" : "Geçmiş"}</button>
          <button class="btn sm-ghost" data-chat-new="${kind}">${icon("pencil")} Yeni</button>`;
    if (page) $("#chatTools").innerHTML = tools;
    return `<div class="${page ? "chat-page" : "card chat-card"}" id="chatCard-${kind}">
      ${page ? "" : `<div class="chat-top"><h2>${KINDS[kind].title}</h2><div class="chat-top-btns">${tools}</div></div>`}
      ${histOpen[kind] ? `<div class="thread-list">${histHTML(kind)}</div>` : ""}
      ${page && histOpen[kind] ? "" : `<div class="chat" id="chatBox-${kind}" data-thread="${esc(active[kind] || "")}">${chat || (page ? `<div class="chat-hello"><b>fitnessAI</b><span>Antrenman, yemek, dizin… aklındakini sor.</span></div>` : "")}</div>`}
      <div class="chat-bar">
      ${pend[kind].length ? `<div class="ask-imgs">${pend[kind].map((im, i) => `<div><img src="${im.url}" alt=""><button data-rm-img="${kind}:${i}" aria-label="Kaldır">${icon("x")}</button></div>`).join("")}</div>` : ""}
      <div class="composer">
      <label class="icon-btn" for="chatFile-${kind}" title="Fotoğraf ekle" aria-label="Fotoğraf ekle">${icon("image")}</label>
      <textarea id="chatText-${kind}" class="chat-input" rows="1" enterkeyhint="send" placeholder="${kind === "food"
        ? "Ne yemelisin? Örn: köfte mi lahmacun mu?"
        : kind === "edit" ? "Ne değişsin?" : "Aklındakini sor…"}"></textarea>
      <button class="send" data-chat-send="${kind}" aria-label="Gönder" ${gemKey() && !busy[kind] ? "" : "disabled"}>${icon("send")}</button>
      </div>
      <input type="file" id="chatFile-${kind}" data-chat-file="${kind}" accept="image/*" multiple hidden>
      <div id="chatMsg-${kind}" class="small" style="margin-top:8px">${!gemKey() ? noKeyHint() : ""}</div>
      ${modelSelectHTML(kind)}
      </div>
    </div>`;
  }
  const noKeyHint = () => `<span class="muted">Bunun için <button class="linkbtn" data-goto="settings">Ayarlar</button>'dan Gemini anahtarını gir.</span>`;
  // Kaydırma: yeni mesajda son sorunun başına gider; diğer yenilemelerde okuduğun yerde kalır
  function keepScroll(kind, render, scroll) {
    const old = $("#chatBox-" + kind), at = old && { top: old.scrollTop, h: old.scrollHeight, id: old.dataset.thread };
    render();
    const box = $("#chatBox-" + kind);
    if (!box) return;
    if (!scroll && at && at.id === box.dataset.thread) { box.scrollTop = scroll === null ? at.top + box.scrollHeight - at.h : at.top; return; }
    const last = scroll && [...box.querySelectorAll(".msg.me")].pop();
    box.scrollTop = last ? last.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 8 : box.scrollHeight;
  }
  // scroll: true = son soruya git, null = üste eski mesajlar eklendi, boş = yerinde kal
  function rerenderChat(kind, scroll) {
    const card = $("#chatCard-" + kind);
    if (!card) return;
    const ta = $("#chatText-" + kind), txt = ta?.value || "", focused = ta && document.activeElement === ta;
    keepScroll(kind, () => {
      card.outerHTML = chatCardHTML(kind);
      const el = $("#chatText-" + kind);
      el.value = txt; if (txt) autoGrow(el);
      if (focused) el.focus({ preventScroll: true });
      renderUsage();
    }, scroll);
  }
  const chatMsg = (kind, s, c = "") => { const m = $("#chatMsg-" + kind); if (m) { m.className = "small " + c; m.textContent = s; } };
  function renderChatView() {
    keepScroll("genel", () => { $("#view-chat").innerHTML = chatCardHTML("genel"); renderUsage(); });
  }
  // Telefonda klavye açılınca sohbet ekranı görünen alana sığsın (yazma kutusu klavyenin üstünde kalır)
  const vv = window.visualViewport;
  function fitChat() {
    if (view !== "chat" || !vv || vv.scale > 1.01) return;
    document.documentElement.style.setProperty("--vvh", Math.round(vv.height) + "px");
    if (window.scrollY) window.scrollTo(0, 0);
  }
  vv?.addEventListener("resize", fitChat);

  // Sohbet olayları (Kalori ve Sohbet sekmeleri)
  document.addEventListener("click", async (ev) => {
    if (!ev.target.closest("main, #chatTools")) return;
    const zi = ev.target.closest("[data-zoom-img]");
    if (zi) {
      const lb = $("#lightbox");
      lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Kapat">${icon("x")}</button><img class="lb-img" src="${esc(zi.dataset.zoomImg)}" alt="">`;
      lb.hidden = false;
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
    if (t.dataset.chatMore) { showAll[t.dataset.chatMore] = true; rerenderChat(t.dataset.chatMore, null); return; }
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
      if (busy[kind]) return;
      histOpen[kind] = false;
      newThread(kind);
      rerenderChat(kind);
      if (matchMedia("(pointer: fine)").matches) $("#chatText-" + kind)?.focus({ preventScroll: true });
      return;
    }
    if (t.dataset.chatDel || t.dataset.chatDelall) {
      const one = t.dataset.chatDel, kind = one ? threads[one]?.kind : t.dataset.chatDelall;
      if (!kind) return;
      if (busy[kind]) { toast("Silinemedi", "Cevap gelince tekrar dene.", true); return; }
      if (!t.dataset.confirm) { // yanlışlıkla silinmesin: ikinci basışta siler
        const html = t.innerHTML;
        t.dataset.confirm = "1"; t.textContent = one ? "Sil?" : "Hepsi silinsin mi? Tekrar bas";
        setTimeout(() => { if (t.isConnected) { delete t.dataset.confirm; t.innerHTML = html; } }, 4000);
        return;
      }
      deleteThreads(kind, one ? [one] : threadsOf(kind).filter((x) => x.msgs.length).map((x) => x.id));
      rerenderChat(kind);
      toast(one ? "Sohbet silindi" : "Tüm geçmiş silindi");
      return;
    }
    if (t.dataset.chatSend) {
      const kind = t.dataset.chatSend;
      const text = $("#chatText-" + kind).value.trim();
      if (!text && !pend[kind].length) { chatMsg(kind, "Bir şey yaz ya da fotoğraf ekle.", "bad"); return; }
      busy[kind] = true;
      histOpen[kind] = false;
      $("#chatText-" + kind).value = ""; autoGrow($("#chatText-" + kind));
      clearDraft("chatText-" + kind);
      rerenderChat(kind, true);
      try {
        await sendMsg(kind, text);
        busy[kind] = false;
        rerenderChat(kind, true);
        if (lastNote) chatMsg(kind, lastNote, "muted");
      } catch (e) {
        busy[kind] = false;
        rerenderChat(kind, true);
        chatMsg(kind, askError(e), "bad");
      }
    }
  });
  // Enter gönderir, Shift + Enter alt satıra geçer (Sohbet ve Düzenle)
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" || ev.shiftKey || ev.isComposing || ev.keyCode === 229 || !ev.target.id?.startsWith("chatText-")) return;
    ev.preventDefault();
    $(`[data-chat-send="${ev.target.id.slice(9)}"]`)?.click();
  });
  document.addEventListener("change", async (ev) => {
    const kind = ev.target.dataset?.chatFile;
    if (!kind) return;
    const files = [...ev.target.files].slice(0, Math.max(0, 4 - pend[kind].length));
    try { for (const f of files) pend[kind].push(await shrink(f)); }
    catch (e) { chatMsg(kind, e.message, "bad"); }
    rerenderChat(kind);
  });

  // Kayıt: { id, ts, time "HH:MM", text, foods, acts, note }. Günün toplamı kayıtlardan hesaplanır.
  // ts: notun yazıldığı an; listedeki sıra buna göredir
  function entryFrom(text, data, ts) {
    return {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: ts || Date.now(),
      text,
      foods: (data.foods || []).map((f) => ({ name: String(f.name || "?"), kcal: n0(f.kcal), protein: n0(f.protein) })),
      acts: (data.activities || []).map((a) => ({ name: String(a.name || "?"), kcal: n0(a.kcal), ...(a.steps ? { steps: n0(a.steps) } : {}) })),
      note: String(data.note || ""),
    };
  }
  // Yazılış sırası: ilk yazılan en üstte
  const inOrder = (entries) => [...entries].sort((a, b) => a.ts - b.ts);
  function dayFromEntries(entries, old) {
    const list = fixQuickSteps(inOrder(entries));
    const foods = list.flatMap((e) => e.foods);
    // Adım: günün toplamıdır, sadece en son yazılan geçerli
    const stepActs = list.flatMap((e) => e.acts.filter((a) => a.steps).map((a) => ({ ...a, ts: e.ts })));
    const lastStep = stepActs.sort((a, b) => a.ts - b.ts).pop();
    const acts = [...list.flatMap((e) => e.acts.filter((a) => !a.steps)), ...(lastStep ? [{ name: lastStep.name, kcal: lastStep.kcal, steps: lastStep.steps }] : [])];
    const intake = foods.reduce((s, f) => s + f.kcal, 0);
    const base = baseBurn(profile);
    const burn = base + acts.reduce((s, a) => s + a.kcal, 0);
    return { entries: list, text: list.map((e) => e.text).join("\n"), foods, acts, intake, base, burn, protein: foods.reduce((s, f) => s + f.protein, 0), deficit: burn - intake, note: "", u: Date.now() };
  }
  // ---------- Hızlı ekle (Gemini'siz, sabit hesap) ----------
  // Kayıtta q alanı: "drink:<id>", "steps", "workout", "tread". Hesaplar sadece EK yakımı verir (BMR × 1.2 ayrıca sayılıyor).
  const DRINKS = [
    { id: "cay", name: "Çay", unit: "bardak çay (şekersiz)", kcal: 2 },
    { id: "granul", name: "Granül kahve", unit: "fincan granül kahve (sade)", kcal: 5 },
    { id: "filtre", name: "Filtre kahve", unit: "kupa filtre kahve (sade)", kcal: 5 },
  ];
  const kg = () => +profile.weight || 75;
  // Adım: dinlenmenin üstüne ~0,00045 kcal × kilo / adım (80 kg → 10.000 adım ≈ 360 kcal)
  const stepKcal = (steps) => n0(steps * 0.00045 * kg());
  // Yürüyüş bandı: ACSM denklemi (dinlenme hariç net O2), 1 L O2 ≈ 5 kcal
  function treadCalc(incline, speed, min) {
    const S = speed * 1000 / 60, G = incline / 100, run = speed >= 7.5;
    const vo2 = run ? 0.2 * S + 0.9 * S * G : 0.1 * S + 1.8 * S * G;
    const stride = ((+profile.height || 175) / 100) * (run ? 0.65 : 0.415);
    return { kcal: n0(vo2 * kg() / 1000 * 5 * min), steps: n0(S * min / stride) };
  }
  // Ağırlık antrenmanı: sadece hareket sayısı girilir, her hareket ortalama 3 set × 12 tekrar sayılır.
  // Set içi tekrar başına ~3,5 sn, net ~0,09 kcal × kilo / dk; setler arası 75 sn dinlenme,
  // net ~0,02 kcal × kilo / dk; üstüne %10 antrenman sonrası yakım (EPOC).
  const SETS = 3, REPS = 12, REST_SEC = 75;
  function workoutCalc(ex) {
    const sets = ex * SETS;
    const work = sets * REPS * 3.5 / 60, rst = Math.max(0, sets - 1) * REST_SEC / 60;
    return { kcal: n0((work * 0.09 + rst * 0.02) * kg() * 1.1), min: n0(work + rst), sets };
  }
  const workoutCount = () => quickLast.wN || 6;
  const workoutHint = (c) => `${c.sets} set · ~${c.min} dk · ~${fmt(c.kcal)} kcal`;
  const treadHint = (c) => `~${fmt(c.kcal)} kcal`;
  // Günlük adım bant dışıdır (bantta telefon taşınmıyor): banttan düşülmez.
  // Önceki sürümün "bant hariç" düşülmüş kayıtlarını da tam adımla yeniden hesaplar.
  function fixQuickSteps(list) {
    return list.map((e) => {
      if (e.q !== "steps") return e;
      return { ...e, acts: e.acts.map((a) => (a.steps ? { ...a, kcal: stepKcal(a.steps), name: `Günlük adım (${fmt(a.steps)})` } : a)) };
    });
  }
  // Seçili tarihte programda hangi antrenman var
  function workoutOn(k) {
    const d = new Date(k + "T12:00:00");
    const idx = (d.getDay() + 6) % 7;
    const mon = new Date(d); mon.setDate(d.getDate() - idx);
    const keep = weekOffset;
    weekOffset = Math.round((new Date(iso(mon) + "T12:00:00") - new Date(iso(monday) + "T12:00:00")) / (7 * 864e5));
    const w = weekPlan()[idx];
    weekOffset = keep;
    return w && !w.rest ? w.title : "";
  }
  const workoutTitles = () => [...new Set(PROGRAM.week.filter(Boolean).map((w) => w.title))];
  // Programdaki "15 eğim, 5 hız" ve "25–30 dk" yazılarından bant varsayılanları
  function treadDefaults() {
    const s = PROGRAM.routine.morning || PROGRAM.routine.after || "";
    const inc = +(s.match(/(\d+(?:[.,]\d+)?)\s*eğim/i) || [])[1]?.replace(",", ".") || 15;
    const spd = +(s.match(/(\d+(?:[.,]\d+)?)\s*hız/i) || [])[1]?.replace(",", ".") || 5;
    const min = +(s.match(/(\d+)\s*(?:[–-]\s*\d+\s*)?dk/i) || [])[1] || 25;
    return { inc, spd, min };
  }
  const QUICK_KEY = "fitness-quick-last"; // son girilen bant/antrenman değerleri
  let quickLast = readJSON(QUICK_KEY) || {};
  const treadOk = (inc, spd, min) => inc >= 0 && inc <= 30 && spd > 0 && spd <= 25 && min > 0 && min < 300;
  function rememberQuick(x) { Object.assign(quickLast, x); localStorage.setItem(QUICK_KEY, JSON.stringify(quickLast)); }
  let quickOpen = true;
  function quickHTML() {
    const day = entriesOf(calDate);
    const cnt = (id) => (day.find((e) => e.q === "drink:" + id)?.n || 0);
    const stepE = day.find((e) => e.q === "steps");
    const td = quickLast.tread || treadDefaults(); // en son girilen; hiç girilmediyse programdaki
    const planned = workoutOn(calDate), skipped = isSkipped(calDate);
    const titles = workoutTitles();
    const wSel = planned;
    const tc = treadCalc(td.inc, td.spd, td.min);
    const wEx = workoutCount();
    const wc = workoutCalc(wEx);
    return `<details class="quick" ${quickOpen ? "open" : ""}>
      <summary>Hızlı ekle</summary>
      <div class="quick-row drinks">
        ${DRINKS.map((d) => `<div class="q-drink ${cnt(d.id) ? "on" : ""}">
          <button class="q-step" data-quick-drink="${d.id}" data-delta="-1" aria-label="${esc(d.name)} bir azalt" ${cnt(d.id) ? "" : "disabled"}>−</button>
          <span class="q-name">${esc(d.name)} <b>${cnt(d.id)}</b></span>
          <button class="q-step" data-quick-drink="${d.id}" data-delta="1" aria-label="${esc(d.name)} bir artır">+</button>
        </div>`).join("")}
      </div>
      <div class="quick-row">
        <label class="q-lbl" for="qSteps">Günlük adım <span>bant hariç</span></label>
        <input id="qSteps" type="number" inputmode="numeric" placeholder="ör. 11000" value="${stepE ? stepE.acts[0]?.steps || "" : ""}">
        <button class="btn sm" data-quick="steps">${stepE ? "Güncelle" : "Ekle"}</button>
      </div>
      ${skipped ? `<div class="quick-row">
        <span class="q-lbl">Antrenman</span>
        <span class="q-skipped">Yapmadım olarak işaretli</span>
        ${skipBtn(calDate, false, "btn sm", "Geri al")}
      </div>` : !planned ? "" : `<div class="quick-row">
        <div class="q-lbl q-lbl-row"><span>Antrenman</span>${skipBtn(calDate, true, "linkbtn", "Yapmadım")}</div>
        <select id="qWork">${titles.map((t) => `<option ${t === wSel ? "selected" : ""}>${esc(t)}</option>`).join("")}<option value="__other">Diğer (ağırlık)</option></select>
        <input id="qEx" type="number" inputmode="numeric" class="q-num" value="${wEx}"><span class="q-unit">hareket</span>
        <button class="btn sm" data-quick="workout">Ekle</button>
        <small id="qWorkK" class="q-note">${workoutHint(wc)}</small>
      </div>`}
      <div class="quick-row">
        <label class="q-lbl">Yürüyüş bandı</label>
        <input id="qInc" type="number" inputmode="decimal" class="q-num" value="${td.inc}"><span class="q-unit">eğim</span>
        <input id="qSpd" type="number" inputmode="decimal" class="q-num" value="${td.spd}"><span class="q-unit">hız</span>
        <input id="qMin" type="number" inputmode="numeric" class="q-num" value="${td.min}"><span class="q-unit">dk</span>
        <button class="btn sm" data-quick="tread">Ekle</button>
        <small id="qTreadK" class="q-note">${treadHint(tc)}</small>
      </div>
    </details>`;
  }
  // Ekranın üstünde kısa bildirim: eklendi mi, neden eklenmedi (kaydırılan yerden bağımsız görünür)
  let toastTimer = 0;
  function toast(title, sub = "", bad = false) {
    let el = $("#toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.classList.remove("show");
    el.classList.toggle("bad-toast", bad);
    el.innerHTML = `<span class="toast-ico">${icon(bad ? "x" : "check")}</span><div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
    void el.offsetWidth; // art arda eklemede giriş hareketi yeniden oynasın
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), bad ? 4000 : 2800);
  }
  const toastDay = (k) => (k === iso(today) ? "" : `${dayLabel(k)} · `);
  // Hızlı kaydı güne ekle (aynı türdeki eskisinin yerine geçebilir)
  // Yeni kayıt listenin sonuna girer; çay/kahve sayısı değişince ilk eklendiği yerde kalır.
  // Adımda en son yazılan geçerli olduğu için onun sırası güncellenir.
  function addQuick(k, e, replaceQ) {
    let list = entriesOf(k);
    const old = replaceQ && list.find((x) => x.q === replaceQ);
    const full = { id: old ? old.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: old && replaceQ !== "steps" ? old.ts : Date.now(), note: "", foods: [], acts: [], ...e };
    list = old ? list.map((x) => (x.id === old.id ? full : x)) : [...list, full];
    list = list.filter((x) => x.foods.length || x.acts.length);
    if (list.length) cal[k] = dayFromEntries(list, cal[k]); else delete cal[k];
    saveCalDay(k);
    const y = window.scrollY; renderCal(); restoreDrafts(); window.scrollTo(0, y);
  }
  function drinkEntry(d, n) {
    return { q: "drink:" + d.id, n, text: `${n} ${d.unit}`, foods: n ? [{ name: `${n} ${d.unit}`, kcal: d.kcal * n, protein: 0 }] : [] };
  }
  const numIn = (id) => +String($("#" + id)?.value || "").replace(",", ".");
  const dec = (x) => String(x).replace(".", ",");
  function stepsEntry(s) {
    return { q: "steps", p: { steps: s }, text: `Günlük adım ${fmt(s)}`, acts: [{ name: `Günlük adım (${fmt(s)})`, kcal: stepKcal(s), steps: s }] };
  }
  function workoutEntry(title, ex) {
    const c = workoutCalc(ex);
    const name = `${title} antrenmanı · ${ex} hareket × ${SETS}×${REPS} (~${c.min} dk)`;
    return { q: "workout", p: { title, ex }, text: name, acts: [{ name, kcal: c.kcal }] };
  }
  function treadEntry(inc, spd, min) {
    const c = treadCalc(inc, spd, min);
    const name = `Yürüyüş bandı ${min} dk · ${dec(inc)} eğim · ${dec(spd)} hız`;
    return { q: "tread", p: { inc, spd, min }, text: name, acts: [{ name, kcal: c.kcal }] };
  }
  // Hızlı kaydın değerleri (eski kayıtlarda yazıdan çıkarılır)
  function quickParams(e) {
    if (e.p) return e.p;
    const num = (x) => +String(x || "").replace(",", ".");
    if (e.q === "tread") { const m = e.text.match(/(\d+) dk · ([\d,.]+) eğim · ([\d,.]+) hız/) || []; return { min: num(m[1]) || 25, inc: num(m[2]), spd: num(m[3]) || 5 }; }
    if (e.q === "workout") return { title: e.text.split(" antrenmanı")[0], ex: num((e.text.match(/(\d+) hareket/) || [])[1]) || 6 };
    if (e.q === "steps") return { steps: e.acts[0]?.steps || 0 };
    return {};
  }
  function handleQuick(t) {
    const k = calDate;
    if (t.dataset.quickDrink) {
      const d = DRINKS.find((x) => x.id === t.dataset.quickDrink);
      const cur = entriesOf(k).find((e) => e.q === "drink:" + d.id)?.n || 0;
      const n = Math.max(0, cur + (+t.dataset.delta || 1));
      if (n !== cur) addQuick(k, drinkEntry(d, n), "drink:" + d.id);
      return true;
    }
    const kind = t.dataset.quick;
    if (!kind) return false;
    if (kind === "steps") {
      const s = n0(numIn("qSteps"));
      if (!(s > 0 && s < 100000)) { toast("Eklenmedi", "Adım sayısını yaz.", true); return true; }
      const had = entriesOf(k).some((e) => e.q === "steps");
      addQuick(k, stepsEntry(s), "steps");
      toast(had ? "Günlük adım güncellendi" : "Günlük adım eklendi", `${toastDay(k)}${fmt(s)} adım · ${fmt(stepKcal(s))} kcal`);
      return true;
    }
    if (kind === "workout") {
      if (!workoutOn(k) || isSkipped(k)) return true; // off günü ya da "yapmadım": antrenman eklenmez
      const v = $("#qWork").value, title = v === "__other" ? "Ağırlık" : v;
      const ex = n0(numIn("qEx"));
      if (!(ex > 0 && ex <= 20)) { toast("Eklenmedi", "Kaç hareket yaptığını yaz (1–20).", true); return true; }
      rememberQuick({ wN: ex });
      addQuick(k, workoutEntry(title, ex));
      toast("Antrenman eklendi", `${toastDay(k)}${title} · ${ex} hareket · ${fmt(workoutCalc(ex).kcal)} kcal`);
      return true;
    }
    if (kind === "tread") {
      const inc = numIn("qInc"), spd = numIn("qSpd"), min = n0(numIn("qMin"));
      if (!treadOk(inc, spd, min)) { toast("Eklenmedi", "Eğim (0–30), hız (km/s) ve dakikayı yaz.", true); return true; }
      rememberQuick({ tread: { inc, spd, min } }); // alanlar son girilen değerlerde kalır
      addQuick(k, treadEntry(inc, spd, min));
      const cnt = dayItems(k).acts.filter(isWalk).length;
      toast("Yürüyüş eklendi", `${toastDay(k)}${min} dk · ${fmt(treadCalc(inc, spd, min).kcal)} kcal${cnt > 1 ? ` · toplam ${cnt} kayıt` : ""}`);
      return true;
    }
    return false;
  }

  // Eski "gün sonu" kayıtlarını tek bir kayda çevir (kaybolmasın)
  function entriesOf(k) {
    const r = cal[k];
    if (!r) return [];
    if (Array.isArray(r.entries)) return r.entries;
    return [{ id: "eski", ts: r.u || Date.now(), text: r.text || "Gün sonu kaydı", foods: r.foods || [], acts: r.acts || [], note: r.note || "" }];
  }

  function dayLabel(k) {
    const d = new Date(k + "T12:00:00");
    if (k === iso(today)) return "Bugün";
    const y = new Date(today); y.setDate(today.getDate() - 1);
    if (k === iso(y)) return "Dün";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });
  }
  const longDate = (k) => new Date(k + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
  const shiftDay = (k, n) => { const d = new Date(k + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };

  // Günlük kayıtta tıklanan gün: seçili günü değiştirmeden sadece alttaki kartı değiştirir
  let previewDay = null;
  const previewKey = () => previewDay || calDate;
  function previewHTML() {
    const k = previewKey();
    const r = cal[k];
    return r ? resultHTML(r, k) : "";
  }
  function showPreview(k) {
    calDate = k > iso(today) ? iso(today) : k;
    previewDay = null;
    const y = window.scrollY;
    renderCal();
    window.scrollTo(0, y);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // Günün kalemleri, ait oldukları kayıtla birlikte (adım: sadece en son yazılan geçerli)
  function dayItems(k) {
    const list = inOrder(entriesOf(k));
    const foods = list.flatMap((e) => e.foods.map((f, i) => ({ ...f, eid: e.id, i })));
    const acts = list.flatMap((e) => e.acts.map((a, i) => ({ ...a, eid: e.id, i, ts: e.ts, q: e.q, text: e.acts.length === 1 ? e.text : "" })));
    const steps = acts.filter((a) => a.steps).sort((a, b) => a.ts - b.ts);
    return { foods, acts: [...acts.filter((a) => !a.steps), ...steps.slice(-1)] };
  }
  // Alttaki listede bir satır: düzenle + sil; düzenlenen kaydın ilk satırının altında düzenleyici açılır
  let editItem = null; // düzenlenen kaydın kimliği
  function itemLine(k, it, type, label) {
    const e = entriesOf(k).find((x) => x.id === it.eid);
    const busyE = pendingQ.some((x) => x.replace === it.eid && !x.err);
    const canEdit = e && e.id !== "eski" && !(e.q || "").startsWith("drink:") && !busyE;
    const first = e && (type === "f" ? it.i === 0 : !e.foods.length && it.i === 0);
    const line = `<div class="cal-line"><span>${label}${busyE ? ` <small class="typing">${icon("sparkle")} yeniden hesaplanıyor…</small>` : ""}</span><b>${fmt(it.kcal)}</b>
      ${canEdit ? `<button class="icon-btn item-del" data-item-edit="${esc(it.eid)}" aria-label="Düzenle">${icon("pencil")}</button>` : ""}
      ${busyE ? "" : `<button class="icon-btn item-del" data-item-del="${esc(it.eid)}|${type}|${it.i}" aria-label="Sil">${icon("x")}</button>`}</div>`;
    return line + (editItem === it.eid && first ? itemEditorHTML(e) : "");
  }
  function itemEditorHTML(e) {
    const p = quickParams(e);
    const num = (id, v, unit, mode = "numeric") => `<input id="${id}" type="number" inputmode="${mode}" class="q-num" value="${esc(v)}"><span class="q-unit">${unit}</span>`;
    const body = e.q === "tread" ? num("eInc", p.inc, "eğim", "decimal") + num("eSpd", p.spd, "hız", "decimal") + num("eMin", p.min, "dk")
      : e.q === "workout" ? `<span class="q-unit">${esc(p.title)}</span>` + num("eEx", p.ex, "hareket")
      : e.q === "steps" ? `<input id="eSteps" type="number" inputmode="numeric" value="${esc(p.steps)}" style="flex:1"><span class="q-unit">adım</span>`
      : `<textarea id="eText" class="chat-input" rows="2" style="margin:0">${esc(e.text)}</textarea>`;
    return `<div class="item-edit"><div class="quick-row" style="margin:0">${body}</div>
      ${e.q ? "" : `<p class="muted small" style="margin:6px 0 0">Bu kaydın tüm kalemleri yazdığın metinden Gemini ile yeniden hesaplanır.</p>`}
      <div class="btn-row" style="margin-top:8px"><button class="btn primary sm" data-item-save="${esc(e.id)}">Kaydet</button><button class="btn sm" data-item-cancel>Vazgeç</button></div></div>`;
  }
  function saveItemEdit(k, id) {
    const list = entriesOf(k);
    const e = list.find((x) => x.id === id);
    if (!e) return;
    let part = null;
    if (e.q === "tread") {
      const inc = numIn("eInc"), spd = numIn("eSpd"), min = n0(numIn("eMin"));
      if (!(inc >= 0 && inc <= 30) || !(spd > 0 && spd <= 25) || !(min > 0 && min < 300)) return;
      part = treadEntry(inc, spd, min);
    } else if (e.q === "workout") {
      const ex = n0(numIn("eEx")); if (!(ex > 0 && ex <= 20)) return;
      part = workoutEntry(quickParams(e).title, ex);
    } else if (e.q === "steps") {
      const st = n0(numIn("eSteps")); if (!(st > 0 && st < 100000)) return;
      part = stepsEntry(st);
    } else {
      const text = ($("#eText")?.value || "").trim();
      editItem = null;
      if (text.length < 2 || text === e.text) return;
      pendingQ.push({ id: Date.now().toString(36), k, text, replace: id });
      savePending();
      processQueue();
      return;
    }
    editItem = null;
    cal[k] = dayFromEntries(list.map((x) => (x.id === id ? { ...x, ...part } : x)), cal[k]);
    saveCalDay(k);
  }
  // ---------- Yaktıkların: antrenman, adım ve tek satırda toplanan yürüyüşler ----------
  let walkOpen = false; // yürüyüş dökümü basılarak açıldı mı
  const two = (main, sub) => `${esc(main)}${sub ? `<small class="line-sub">${esc(sub)}</small>` : ""}`;
  function isWalk(a) {
    if (a.steps) return false;
    if (a.q) return a.q === "tread";
    const n = a.name.toLocaleLowerCase("tr");
    // "Göğüs antrenmanı + yürüyüş" gibi karışık kalem yürüyüş sayılmaz; "antrenman sonrası yürüyüş" sayılır
    return /yürüyüş|yürüme|koşu bandı/.test(n) && !/antrenman(?!\S*\s+sonra)/.test(n);
  }
  // Yürüyüşün süresi ve temposu: hızlı kayıtta ve Gemini kaleminde yazıdan okunur
  function walkInfo(a) {
    const find = (...res) => {
      for (const src of [a.name, a.text || ""]) for (const re of res) {
        const m = src.toLocaleLowerCase("tr").match(re);
        if (m) return +m[1].replace(",", ".");
      }
      return null;
    };
    const N = "(\\d+(?:[.,]\\d+)?)";
    const h = find(new RegExp(N + "\\s*saat")), m = find(/(\d+)\s*(?:dk|dakika)/);
    const inc = find(new RegExp(N + "\\s*eğim"), new RegExp("eğim\\s*:?\\s*%?" + N));
    const spd = find(new RegExp(N + "\\s*(?:hız|km\\/)"), new RegExp("hız\\s*:?\\s*" + N));
    const tempo = [inc != null ? `${dec(inc)} eğim` : "", spd != null ? `${dec(spd)} hız` : ""].filter(Boolean).join(" · ");
    return { min: h != null || m != null ? n0((h || 0) * 60 + (m || 0)) : null, tempo };
  }
  // Kaç kayıt olursa olsun tek satır: toplam kalori + kayıt sayısı; basınca her kayıt alt alta
  function walksHTML(k, walks) {
    if (!walks.length) return "";
    const list = walks.map((a) => ({ ...a, ...walkInfo(a) }));
    // Bir kaydın süresi bilinmiyorsa eksik toplam gösterme
    const mins = list.every((a) => a.min != null) ? ` · ${list.reduce((s, a) => s + a.min, 0)} dk` : "";
    const rows = list.map((a) => itemLine(k, a, "a", a.tempo && a.min != null ? `<strong>${a.min} dk</strong><small class="line-sub">${esc(a.tempo)}</small>` : esc(a.name))).join("");
    const open = walkOpen || list.some((a) => a.eid === editItem);
    return `<div class="walk-group ${open ? "open" : ""}">
      <button class="cal-line walk-head" data-walk-toggle aria-expanded="${open}"><span>${two("Yürüyüş / koşu bandı", `${list.length} kayıt${mins}`)}</span><b>${fmt(list.reduce((s, a) => s + a.kcal, 0))}</b><i class="line-gap">${icon("right")}</i></button>
      <div class="walk-list">${rows}</div>
    </div>`;
  }
  function burnedHTML(k) {
    const acts = dayItems(k).acts;
    const label = (a) => {
      if (a.steps) return two("Günlük adım", `${fmt(a.steps)} adım`);
      if (a.q === "workout") { const [m, ...rest] = a.name.split(" · "); return two(m, rest.join(" · ")); }
      return esc(a.name);
    };
    const line = (a) => itemLine(k, a, "a", label(a));
    // Yürüyüş en sonda: dökümü açılınca diğer satırlar yerinden oynamaz
    return acts.filter((a) => !a.steps && !isWalk(a)).map(line).join("") + acts.filter((a) => a.steps).map(line).join("") + walksHTML(k, acts.filter(isWalk));
  }
  // Günün özeti: en üstte, tek bakışta
  function summaryHTML(k) {
    const r = cal[k], def = r ? r.deficit : 0;
    const b = budgetInfo(k), left = b.target - (r ? r.intake : 0), isToday = k === iso(today);
    const goal = isToday
      ? (left > 0 ? ["", `Hedefin için bugün <b>${fmt(left)} kcal</b> daha yiyebilirsin`] : ["miss", "Bugünkü yemek hakkın doldu"])
      : r ? (def >= b.goal ? ["hit", `${icon("check")} ${fmt(b.goal)} kcal açık hedefi tuttu`] : ["miss", `${fmt(b.goal)} kcal açık hedefi tutmadı`]) : null;
    return `<section class="card sum">
      <div class="cal-big ${!r ? "" : def >= 0 ? "good" : "bad"}"><span>${def >= 0 ? "Kalori açığı" : "Kalori fazlası"}</span><b>${r ? fmt(Math.abs(def)) : "–"}</b><small>kcal</small></div>
      ${goal ? `<p class="goal-line ${goal[0]}">${goal[1]}</p>` : ""}
      <div class="sum-3">
        <div><span>Alınan</span><b>${r ? fmt(r.intake) : "–"}</b></div>
        <div><span>Yakılan</span><b>${r ? fmt(r.burn) : "–"}</b></div>
        <div><span>Protein</span><b>${!r || r.manual ? "–" : fmt(r.protein) + " g"}</b></div>
      </div>
    </section>`;
  }
  function resultHTML(r, k) {
    const foods = dayItems(k).foods;
    return `<section class="card cal-result">
      ${r.note ? `<p class="cal-note">${icon("sparkle")} ${esc(r.note)}</p>` : ""}
      <h3 class="cal-h"><span>Yediklerin</span><b>${fmt(r.intake)}</b></h3>
      ${foods.map((f) => itemLine(k, f, "f", esc(f.name))).join("") || `<p class="muted small">Yemek yazılmamış.</p>`}
      <h3 class="cal-h"><span>Yaktıkların</span><b>${fmt(r.burn)}</b></h3>
      <div class="cal-line"><span>${two("Temel yakım", "nefes, sindirim, oturma")}</span><b>${fmt(r.base)}</b><i class="line-gap"></i></div>
      ${burnedHTML(k)}
      <div class="list-foot"><span class="muted small">Tahmindir, ±%15 sapabilir.</span><button class="linkbtn day-del" id="calDel">Günü sil</button></div>
    </section>`;
  }

  // Günlük kayıt: haftalık grafik (Pzt–Paz), oklarla haftalar arası
  let histWeek = 0; // 0 = bu hafta, -1 = geçen hafta …
  function historyHTML() {
    const chatDays = [...new Set(Object.values(threads).flatMap((t) => t.msgs).filter((m) => m.r === "u").map(msgDay))];
    const keys = [...new Set([...Object.keys(cal), ...chatDays])].sort().reverse();
    const calKeys = keys.filter((k) => cal[k]);
    if (!keys.length) return `<div class="card" id="histCard"><h2>Haftalık gidişat</h2><p class="muted small">Henüz kayıt yok.</p></div>`;
    const sum = (ks) => ks.reduce((s, k) => s + cal[k].deficit, 0);
    const kg = (x) => (Math.abs(x) / 7700).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    const totLine = (label, ks) => {
      const t = sum(ks);
      return `<div><span>${label} <small class="muted">(${ks.length} gün)</small></span>${ks.length ? `<b class="${t >= 0 ? "good" : "bad"}">${t >= 0 ? "−" : "+"}${fmt(Math.abs(t))} kcal</b><small class="muted">≈ ${kg(t)} kg ${t >= 0 ? "yağ" : "fazla"}</small>` : `<b class="muted">–</b>`}</div>`;
    };
    // Gösterilen haftanın günleri (Pazartesi başlar)
    const t0 = new Date(today); t0.setDate(today.getDate() - ((today.getDay() + 6) % 7) + histWeek * 7);
    const week = Array.from({ length: 7 }, (_, i) => shiftDay(iso(t0), i));
    const fmtD = (k, o) => new Date(k + "T12:00:00").toLocaleDateString("tr-TR", o);
    const range = `${fmtD(week[0], { day: "numeric", month: week[0].slice(5, 7) === week[6].slice(5, 7) ? undefined : "short" })} – ${fmtD(week[6], { day: "numeric", month: "long" })}`;
    const weekKeys = week.filter((k) => cal[k]);
    const max = Math.max(500, ...weekKeys.map((k) => Math.abs(cal[k].deficit)));
    const bars = week.map((k, i) => {
      const r = cal[k];
      const future = k > iso(today);
      const h = r ? Math.max(5, Math.round((Math.abs(r.deficit) / max) * 100)) : 0;
      return `<button class="bar ${k === previewKey() ? "active" : ""} ${k === iso(today) ? "today" : ""}" data-cal-day="${k}" ${future ? "disabled" : ""} aria-label="${esc(longDate(k))}${r ? ": " + (r.deficit >= 0 ? "açık " : "fazla ") + fmt(Math.abs(r.deficit)) + " kcal" : ""}">
        <span class="bar-val ${r ? (r.deficit >= 0 ? "good" : "bad") : ""}">${r ? (r.deficit >= 0 ? "−" : "+") + fmt(Math.abs(r.deficit)) : ""}</span>
        <span class="bar-up">${r && r.deficit >= 0 ? `<i style="height:${h}%"></i>` : ""}</span>
        <span class="bar-down">${r && r.deficit < 0 ? `<i style="height:${Math.min(100, h * 3)}%"></i>` : ""}</span>
        <small>${DAY_SHORT[i]}<b>${+k.slice(8)}</b></small>
      </button>`;
    }).join("");
    const rows = [...week].reverse().filter((k) => keys.includes(k)).map((k) => {
      const r = cal[k];
      const n = msgsOn(k).length;
      return `<button class="cal-hist ${k === previewKey() ? "active" : ""}" data-cal-day="${k}">
        <span>${esc(longDate(k))}</span>
        <span class="muted small">${r ? `${fmt(r.intake)} alınan · ${fmt(r.burn)} yakılan` : "kalori kaydı yok"}${n ? ` · ${n} sohbet mesajı` : ""}</span>
        ${r ? `<b class="${r.deficit >= 0 ? "good" : "bad"}">${r.deficit >= 0 ? "−" : "+"}${fmt(Math.abs(r.deficit))}<small>${r.deficit >= 0 ? "açık" : "fazla"}</small></b>` : `<b class="muted">–</b>`}
      </button>`;
    }).join("");
    return `<div class="card" id="histCard">
      <h2>Haftalık gidişat</h2>
      <div class="cal-tot">
        ${totLine(histWeek === 0 ? "Bu hafta" : "O hafta", weekKeys)}
        ${totLine("Bu ay", calKeys.filter((k) => k.startsWith(iso(today).slice(0, 7))))}
        ${totLine("Toplam", calKeys)}
      </div>
      <div class="week-nav">
        <button class="icon-btn" data-hist-week="-1" aria-label="Önceki hafta">${icon("left")}</button>
        <span><b>${esc(range)}</b>${histWeek === 0 ? ` <small class="muted">bu hafta</small>` : ""}</span>
        <button class="icon-btn" data-hist-week="1" aria-label="Sonraki hafta" ${histWeek >= 0 ? "disabled" : ""}>${icon("right")}</button>
      </div>
      <div class="chart weekly">${bars}</div>
      ${rows ? fold("hist", "Gün gün listele", rows) : `<p class="muted small" style="margin:10px 0 0">Bu hafta kayıt yok.</p>`}
    </div>`;
  }

  // Eklenen notlar önce bekleme listesine yazılır: sekme değişse, sayfa kapansa da hesaplanmaya devam eder
  const PENDING_KEY = "fitness-pending-entries";
  let pendingQ = readJSON(PENDING_KEY) || [];
  let queueRunning = false;
  const savePending = () => localStorage.setItem(PENDING_KEY, JSON.stringify(pendingQ));
  function refreshCal() { if (view === "cal") { renderCal(); restoreDrafts(); } }
  async function processQueue() {
    if (queueRunning) return;
    if (!gemKey()) {
      // Anahtar yokken bekleyenler sonsuza kadar "hesaplanıyor" kalmasın: Tekrar dene / Vazgeç çıksın
      let changed = false;
      for (const x of pendingQ) if (!x.err) { x.err = "Gemini anahtarı yok, Ayarlar'dan gir"; changed = true; }
      if (changed) { savePending(); refreshCal(); }
      return;
    }
    queueRunning = true;
    try {
      let item;
      while ((item = pendingQ.find((x) => !x.err))) {
        try {
          const data = await askEntry(item.k, item.text, item.replace, `e-${item.id}${item.again ? "-" + item.again : ""}`);
          if (!pendingQ.some((x) => x.id === item.id)) continue; // bu sırada vazgeçildi
          const e = entryFrom(item.text, data, item.ts);
          const list = entriesOf(item.k);
          const old = item.replace && list.find((x) => x.id === item.replace);
          if (item.replace && !old) { pendingQ = pendingQ.filter((x) => x.id !== item.id); savePending(); refreshCal(); continue; } // bu sırada silindi
          // Düzenleme: eski kaydın yerine geçer (aynı kimlik); değilse yeni kayıt olarak eklenir
          cal[item.k] = dayFromEntries(old ? list.map((x) => (x.id === item.replace ? { ...e, id: old.id, ts: old.ts } : x)) : [...list, e], cal[item.k]);
          saveCalDay(item.k);
          pendingQ = pendingQ.filter((x) => x.id !== item.id);
          savePending();
          refreshCal();
          const note = e.note || lastNote || (!e.foods.length && !e.acts.length ? "Bu notta yemek ya da hareket bulunamadı." : "");
          if (note && item.k === calDate) calMsg(note, "muted");
          const added = [...e.foods, ...e.acts];
          if (added.length) toast(old ? "Kayıt güncellendi" : "Eklendi", `${toastDay(item.k)}${added.map((x) => x.name).join(", ")}`);
        } catch (err) {
          const still = pendingQ.find((x) => x.id === item.id);
          if (still) { still.err = errText(err); savePending(); toast("Eklenmedi", still.err, true); }
          refreshCal();
        }
      }
    } finally { queueRunning = false; }
  }
  function pendingHTML(x) {
    return `<div class="entry pending">
      <div class="entry-body"><div>${esc(x.text)}</div>
        <div class="entry-items">${x.err ? `<span class="bad">Hesaplanamadı: ${esc(x.err)}</span>` : `<span class="typing">${icon("sparkle")} hesaplanıyor…</span>`}</div></div>
      <div class="entry-side">${x.err ? `<button class="btn sm-ghost" data-pend-retry="${esc(x.id)}">Tekrar dene</button>` : ""}
        <button class="icon-btn" data-pend-del="${esc(x.id)}" aria-label="Vazgeç">${icon("x")}</button></div>
    </div>`;
  }
  const openEntries = new Set(); // detayı açılan kayıtlar
  let editingEntry = null;        // düzenlenen kaydın kimliği
  function entryHTML(e) {
    if (pendingQ.some((x) => x.replace === e.id && !x.err)) {
      return `<div class="entry pending">
        <div class="entry-body"><div>${esc((pendingQ.find((x) => x.replace === e.id) || {}).text || e.text)}</div>
        <div class="entry-items"><span class="typing">${icon("sparkle")} yeniden hesaplanıyor…</span></div></div><div class="entry-side"></div></div>`;
    }
    if (editingEntry === e.id) {
      return `<div class="entry editing">
        <div class="entry-body">
          <textarea id="editEntryText" class="chat-input edit-entry" rows="1">${esc(e.text)}</textarea>
          <div class="btn-row" style="margin-top:8px"><button class="btn primary" data-entry-save="${esc(e.id)}">Güncelle</button><button class="btn" data-entry-cancel>Vazgeç</button></div>
        </div><div class="entry-side"></div></div>`;
    }
    const inK = e.foods.reduce((s, f) => s + f.kcal, 0), outK = e.acts.reduce((s, a) => s + a.kcal, 0);
    const items = [...e.foods.map((f) => `${esc(f.name)} <b>+${fmt(f.kcal)}</b>`), ...e.acts.map((a) => `${esc(a.name)} <b class="good">−${fmt(a.kcal)}</b>`)];
    const open = openEntries.has(e.id);
    return `<div class="entry ${open ? "open" : ""}">
      <div class="entry-body" data-entry-toggle="${esc(e.id)}" role="button" aria-expanded="${open}">
        <div>${esc(e.text)}</div>
        ${open ? `${items.length ? `<div class="entry-items">${items.join(" · ")}</div>` : ""}
          ${inK || outK ? `<div class="entry-items">Toplam: ${inK ? `<b>+${fmt(inK)}</b> alınan` : ""}${inK && outK ? " · " : ""}${outK ? `<b class="good">−${fmt(outK)}</b> yakılan` : ""}</div>` : ""}
          ${e.note ? `<div class="entry-note">${esc(e.note)}</div>` : ""}` : ""}
      </div>
      <div class="entry-side">
        <button class="icon-btn" data-entry-edit="${esc(e.id)}" aria-label="Düzenle">${icon("pencil")}</button>
        <button class="icon-btn" data-entry-del="${esc(e.id)}" aria-label="Kaydı sil">${icon("x")}</button></div>
    </div>`;
  }
  // Kayıtlar ve toplam alttaki sonuç kartında; burada sadece hesaplanmakta olan notlar görünür
  function dayCardHTML() {
    const isToday = calDate === iso(today);
    // Gemini'ye yazdığın mesajlar (hızlı eklenenler hariç; onlar alttaki listede) ve hesaplanmakta olanlar
    const msgs = inOrder(entriesOf(calDate)).filter((e) => !e.q);
    const pend = pendingQ.filter((x) => x.k === calDate && (!x.replace || x.err));
    return `<section class="card add">
        <h2>${isToday ? "Ne yedin, ne yaptın?" : esc(dayLabel(calDate)) + " için ekle"}</h2>
        <div class="composer">
          <textarea id="calText" class="chat-input" rows="1" enterkeyhint="send" aria-label="Yediğini ya da yaptığını yaz" placeholder="${isToday ? "Örn: 2 yumurta, 1 dilim peynir" : "Örn: Öğlen tavuk döner ve ayran"}"></textarea>
          <button class="send" id="calGo" aria-label="Hesapla ve ekle" ${gemKey() ? "" : "disabled"}>${icon("send")}</button>
        </div>
        <div id="calMsg" class="small">${!gemKey() ? noKeyHint() : ""}</div>
        ${pend.length ? `<div class="entries">${pend.map(pendingHTML).join("")}</div>` : ""}
        ${msgs.length ? fold("msgs", `Yazdıkların <span class="count">${msgs.length}</span>`, `<div class="entries">${msgs.map(entryHTML).join("")}</div>`) : ""}
        ${modelSelectHTML("entry")}
      </section>
      ${quickHTML()}`;
  }

  // Ekran her yenilendiğinde yarım kalan yazılar (taslaklar) geri gelsin
  function renderCal() { renderCalRaw(); restoreDrafts(); }
  function renderCalRaw() {
    // Eski "bant hariç" düşülmüş adım kayıtlarını bir kerelik tam adımla yeniden hesapla
    for (const k of [calDate, previewKey()]) {
      const r = cal[k];
      if (r && Array.isArray(r.entries) && r.entries.some((e) => e.q === "steps" && e.acts.some((a) => /bant hariç/.test(a.name)))) {
        cal[k] = dayFromEntries(r.entries, r);
        saveCalDay(k);
      }
    }
    const sec = $("#view-cal");
    const p = profile;
    const day = cal[calDate];
    const isToday = calDate === iso(today);
    const _ph = "Örn: 11.000 adım attım. Sabah 25 dk eğimli yürüyüş (15 eğim 5 hız), akşam göğüs antrenmanı 50 dk + 15 dk yürüyüş.\nKahvaltı: 3 yumurta, 2 dilim peynir, 5 zeytin, 1 dilim ekmek.\nÖğle: tavuk döner dürüm, ayran.\nAkşam: 1 tabak kuru fasulye, yarım tabak pilav, salata.\nAra: 1 muz, 1 avuç fındık, 2 çay şekersiz.";
    sec.innerHTML = `
      ${profileOk() ? `
      <div class="day-nav">
        <button class="icon-btn" data-day-shift="-1" aria-label="Önceki gün">${icon("left")}</button>
        <label class="day-nav-mid"><b>${esc(dayLabel(calDate))}</b><span class="muted small">${esc(longDate(calDate))}</span>
          <input type="date" id="calDate" value="${calDate}" max="${iso(today)}"></label>
        <button class="icon-btn" data-day-shift="1" aria-label="Sonraki gün" ${isToday ? "disabled" : ""}>${icon("right")}</button>
      </div>
      ${!isToday ? `<button class="btn block today-btn" id="goToday">${icon("calendar")} Bugüne dön</button>` : ""}
      <div id="syncNote" class="sync-note small"></div>
      <div class="cal-grid">
        <div id="calSum">${summaryHTML(previewKey())}</div>
        <div id="dayCard">${dayCardHTML()}</div>
        <div id="calResult">${previewHTML()}</div>
      </div>
      ${historyHTML()}` : ""}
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
      </div>`}`;
    renderSync();
    renderUsage();
  }

  // Model listesini yenile (seçicilerin seçenekleri için)
  async function fillModels() {
    if (!gemKey()) return;
    await modelIds();
    renderUsage();
  }

  function gemCardHTML() {
    return gemKey() ? `
      <h2>Gemini API anahtarı</h2>
      <p class="small"><span class="good">● Bağlı.</span> Yazdıkların, gönderdiğin görseller ve profil bilgin (yaş, boy, kilo) cevap için Google Gemini'ye gönderilir.</p>
      <p class="muted small" style="margin:6px 0 10px">Model her bölümün altından ayrı seçilir (Bugünkü kalori, Sohbet, Gemini ile değiştir); yanında bugünkü kullanım ve limit yazar. Ücretsiz katmanda Pro olmadığı için listede yok.</p>
      <h3 class="cal-h">Kota ve kullanım</h3>
      <div id="usageBox"></div>
      <p class="muted small" style="margin:8px 0 0">Ücretsiz katman (AI Studio'ya göre): her Flash sürümü günde <b>20</b>, Flash-Lite 3.x günde <b>500</b> istek; dakikada 5 (Lite 15). Kalori hesabı (günün kaydı) önce Flash'ları sırayla kullanır (her sürümün ayrı 20 hakkı var), sonra Flash-Lite'a geçer. Sohbet doğrudan Flash-Lite ile cevaplanır, Flash hakkın kalori hesabına kalır. Hepsi doluysa mesajın kayıtlı kalır, kota yenilenince yeniden gönderebilirsin.</p>
      <button class="btn" id="gemOff" style="margin-top:12px">Anahtarı kaldır (tüm cihazlardan)</button>` : `
      <h2>Gemini API anahtarı (ücretsiz)</h2>
      <p class="muted small">Bugünkü kalori, Sohbet ve Gemini ile değiştir bununla çalışır.</p>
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
    const tg = ev.target.closest("[data-entry-toggle]");
    if (tg) {
      const id = tg.dataset.entryToggle;
      openEntries.has(id) ? openEntries.delete(id) : openEntries.add(id);
      const txt = $("#calText")?.value || "";
      $("#dayCard").innerHTML = dayCardHTML();
      if ($("#calText")) $("#calText").value = txt;
      renderUsage();
      return;
    }
    const t = ev.target.closest("button");
    if (!t) return;
    if (handleQuick(t)) return;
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
      const y = window.scrollY; calDate = nk; previewDay = null; renderCal(); restoreDrafts(); window.scrollTo(0, y);
      return;
    }
    if (t.id === "calGo") {
      const text = $("#calText").value.trim();
      if (text.length < 3) { calMsg("Ne yediğini ya da ne yaptığını yaz.", "bad"); return; }
      const k = calDate;
      pendingQ.push({ id: Date.now().toString(36), k, text, ts: Date.now() });
      savePending();
      clearDraft("calText");
      renderCal();
      $("#calText")?.focus();
      processQueue();
      return;
    }
    if (t.dataset.pendRetry) {
      const x = pendingQ.find((y) => y.id === t.dataset.pendRetry);
      if (x) { delete x.err; x.again = (x.again || 0) + 1; savePending(); renderCal(); restoreDrafts(); processQueue(); }
      return;
    }
    if (t.dataset.pendDel) {
      pendingQ = pendingQ.filter((y) => y.id !== t.dataset.pendDel);
      savePending(); renderCal(); restoreDrafts();
      return;
    }
    if (t.dataset.entryEdit) {
      editingEntry = t.dataset.entryEdit;
      const txt = $("#calText")?.value || "";
      $("#dayCard").innerHTML = dayCardHTML(); if ($("#calText")) $("#calText").value = txt; renderUsage();
      const ta = $("#editEntryText"); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      return;
    }
    if (t.dataset.entryCancel != null) {
      editingEntry = null;
      const txt = $("#calText")?.value || "";
      $("#dayCard").innerHTML = dayCardHTML(); if ($("#calText")) $("#calText").value = txt; renderUsage();
      return;
    }
    if (t.dataset.entrySave) {
      const id = t.dataset.entrySave;
      const text = $("#editEntryText").value.trim();
      const e = entriesOf(calDate).find((x) => x.id === id);
      if (!e || text.length < 2) return;
      editingEntry = null;
      if (text === e.text) { renderCal(); restoreDrafts(); return; }
      pendingQ.push({ id: Date.now().toString(36), k: calDate, text, replace: id });
      savePending();
      renderCal(); restoreDrafts();
      processQueue();
      return;
    }
    if (t.dataset.entryDel) {
      const k = calDate;
      const rest = entriesOf(k).filter((e) => e.id !== t.dataset.entryDel);
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.classList.add("confirm"); t.title = "Silmek için tekrar bas"; return; }
      if (rest.length) cal[k] = dayFromEntries(rest, cal[k]); else delete cal[k];
      saveCalDay(k);
      renderCal();
      return;
    }
    if (t.id === "calDel") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Bütün gün silinsin mi? Tekrar bas"; return; }
      delete cal[calDate];
      pendingQ = pendingQ.filter((x) => x.k !== calDate); // bekleyen notlar hesaplanınca günü geri getirmesin
      savePending();
      saveCalDay(calDate);
      renderCal();
      return;
    }
    if (t.dataset.calDay) { showPreview(t.dataset.calDay); return; }
    if (t.dataset.walkToggle != null) {
      const g = t.closest(".walk-group");
      walkOpen = !g.classList.contains("open");
      g.classList.toggle("open", walkOpen);
      t.setAttribute("aria-expanded", walkOpen);
      return;
    }
    if (t.dataset.itemEdit || t.dataset.itemCancel != null || t.dataset.itemSave) {
      const k = previewKey();
      if (t.dataset.itemEdit) editItem = editItem === t.dataset.itemEdit ? null : t.dataset.itemEdit;
      else if (t.dataset.itemCancel != null) editItem = null;
      else saveItemEdit(k, t.dataset.itemSave);
      const y = window.scrollY; renderCal(); restoreDrafts(); window.scrollTo(0, y);
      if (editItem) { const f = $(".item-edit input, .item-edit textarea"); f?.focus({ preventScroll: true }); }
      return;
    }
    if (t.dataset.itemDel) {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.classList.add("confirm"); t.title = "Silmek için tekrar bas"; return; }
      const [eid, type, idx] = t.dataset.itemDel.split("|");
      const k = previewKey();
      const list = entriesOf(k).map((e) => ({ ...e, foods: [...e.foods], acts: [...e.acts] }));
      const e = list.find((x) => x.id === eid);
      if (!e) return;
      (type === "f" ? e.foods : e.acts).splice(+idx, 1);
      const rest = list.filter((x) => x.foods.length || x.acts.length);
      if (rest.length) cal[k] = dayFromEntries(rest, cal[k]); else delete cal[k];
      saveCalDay(k);
      const y = window.scrollY; renderCal(); restoreDrafts(); window.scrollTo(0, y);
      return;
    }
    if (t.dataset.histWeek) { histWeek = Math.min(0, histWeek + +t.dataset.histWeek); $("#histCard").outerHTML = historyHTML(); return; }
    if (t.id === "goToday") { const y = window.scrollY; calDate = iso(today); previewDay = null; renderCal(); restoreDrafts(); window.scrollTo(0, y); return; }
  });
  $("#view-cal").addEventListener("keydown", (ev) => {
    if (ev.target.id === "calText" && ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); $("#calGo")?.click(); }
    if (ev.key === "Enter" && !ev.shiftKey && ev.target.closest?.(".item-edit")) { ev.preventDefault(); ev.target.closest(".item-edit").querySelector("[data-item-save]")?.click(); return; }
    if (ev.key === "Enter" && ev.target.closest?.(".quick-row")) { ev.preventDefault(); ev.target.closest(".quick-row").querySelector("[data-quick]")?.click(); }
  });
  $("#view-cal").addEventListener("toggle", (ev) => { if (ev.target.classList?.contains("quick")) quickOpen = ev.target.open; }, true);
  $("#view-cal").addEventListener("input", (ev) => {
    if (ev.target.id === "qEx") {
      const ex = n0(numIn("qEx"));
      if (ex > 0 && ex <= 20) rememberQuick({ wN: ex });
      const h = $("#qWorkK"); if (h) h.textContent = workoutHint(workoutCalc(ex));
      return;
    }
    if (!["qInc", "qSpd", "qMin"].includes(ev.target.id)) return;
    const inc = numIn("qInc"), spd = numIn("qSpd"), min = n0(numIn("qMin"));
    if ($("#qInc").value !== "" && treadOk(inc, spd, min)) rememberQuick({ tread: { inc, spd, min } });
    const c = treadCalc(inc, spd, min);
    const h = $("#qTreadK"); if (h) h.textContent = treadHint(c);
  });
  $("#view-cal").addEventListener("change", async (ev) => {
    if (ev.target.id === "calDate" && ev.target.value) { calDate = ev.target.value > iso(today) ? iso(today) : ev.target.value; previewDay = null; renderCal(); }
  });


  // ---------- Ayarlar ----------
  function renderSettings() {
    const sec = $("#view-settings");
    sec.innerHTML = `
      <div class="card"><h2>Görünüm</h2>
        <div class="seg">${Object.entries(THEMES).map(([k, [ic, ad]]) => `<button data-theme-set="${k}">${icon(ic)} ${ad}</button>`).join("")}</div>
        <p class="muted small" style="margin:10px 0 0">Otomatik seçiliyken telefonun ya da bilgisayarın ayarına uyar. Her cihazda ayrı seçilir.</p></div>
      <div class="card" id="gemCard">${gemCardHTML()}</div>
      <div class="card" id="loginCard"><h2>Site girişi</h2><p class="muted small">Yükleniyor…</p></div>
      <div class="card" id="ghCard"></div>
      <div class="card"><h2>Kayıtları yedekle</h2><p class="muted small">Bütün günlerin kalori kayıtlarını Excel'de açılabilen bir dosya (CSV) olarak indirir.</p><button class="btn block" id="calExport">Kayıtları yedekle (dosya indir)</button></div>
      <p class="muted small credit">Profil, kayıtlar, sohbetler, Gemini ve GitHub anahtarları, off günü ve seçimlerin sunucuda saklanır; telefonda ve bilgisayarda aynıdır.</p>
      ${$("#rulesTpl").innerHTML}`;
    applyTheme();
    renderGh();
    fillModels();
    renderUsage();
    renderLogin();
  }
  async function renderLogin() {
    const box = $("#loginCard");
    if (!box) return;
    if (!server) { box.innerHTML = `<h2>Site girişi</h2><p class="muted small">Giriş ayarları sadece yayındaki sitede (yavuz.beydogan.com/antrenman) yapılır.</p>`; return; }
    let s;
    try { s = await api("auth"); } catch (e) { box.innerHTML = `<h2>Site girişi</h2><p class="small bad">${esc(e.message)}</p>`; return; }
    const form = (title, btn) => `
      <div class="login-form">
        <label>Kullanıcı adı<input id="lgUser" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(s.user || "")}"></label>
        ${s.hasLogin ? `<label>Mevcut şifre<input id="lgOld" type="password" autocomplete="current-password"></label>` : ""}
        <label>Yeni şifre<input id="lgPass" type="password" autocomplete="new-password" placeholder="en az 8 karakter"></label>
        <label>Yeni şifre (tekrar)<input id="lgPass2" type="password" autocomplete="new-password"></label>
        <button class="btn primary block" id="lgSave">${btn}</button>
      </div>`;
    box.innerHTML = `<h2>Site girişi</h2>
      ${!s.hasLogin ? `
        <p class="small">Siteye kendi giriş ekranını kur: temaya uygun, <b>Beni hatırla</b> ile o cihazda 1 yıl tekrar sormaz. Sıra önemli: <b>1)</b> burada kullanıcı adı ve şifre belirle, <b>2)</b> yeni ekrandan bir kere giriş yap, <b>3)</b> en son SiteGround'daki eski kilidi kaldır. Eski kilidi önce kaldırma: site açıkta kalır.</p>
        ${form("", "Girişi kur")}` : `
        <p class="small"><span class="good">● Kurulu.</span> Kullanıcı: <b>${esc(s.user)}</b>${s.viaCookie ? " · bu cihaz hatırlanıyor" : ""}</p>
        <details class="tmpl"><summary>Şifreyi değiştir</summary>${form("", "Kaydet")}</details>
        <div class="btn-row" style="margin-top:12px">
          ${s.viaCookie ? `<button class="btn" id="lgOut">Çıkış yap</button>` : ""}
          <button class="btn" id="lgOutAll">Tüm cihazlardan çıkış</button>
        </div>`}
      <div id="lgMsg" class="small" style="margin-top:8px"></div>`;
  }
  $("#view-settings").addEventListener("click", async (ev) => {
    const t = ev.target.closest("button");
    if (!t) return;
    const msg = (s, c = "") => { const m = $("#ghMsg"); if (m) { m.className = "small " + c; m.textContent = s; } };
    const calMsg = (s, c = "") => { const m = $("#gemMsg"); if (m) { m.className = "small " + c; m.textContent = s; } };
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
    if (t.id === "lgSave") {
      const m = $("#lgMsg");
      const user = $("#lgUser").value.trim(), pass = $("#lgPass").value, pass2 = $("#lgPass2").value;
      if (pass !== pass2) { m.className = "small bad"; m.textContent = "Şifreler aynı değil."; return; }
      t.disabled = true;
      try {
        await api("auth_set", { user, pass, old: $("#lgOld")?.value || "" });
        const first = !$("#lgOutAll");
        const st = await api("auth").catch(() => ({}));
        await renderLogin();
        const m2 = $("#lgMsg"); m2.className = "small good";
        if (!first) m2.textContent = "✓ Şifre değişti. Diğer cihazlarda yeniden giriş yapman gerekecek.";
        else { m2.textContent = "✓ Giriş kuruldu. Yeni giriş ekranı açılıyor: bir kere giriş yap (Beni hatırla işaretli kalsın), sonra eski kilidi kaldır."; setTimeout(() => { location.href = "./"; }, 2000); }
      } catch (e) { m.className = "small bad"; m.textContent = e.message; t.disabled = false; }
      return;
    }
    if (t.id === "lgOut" || t.id === "lgOutAll") {
      if (t.id === "lgOutAll" && !t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = "Bütün cihazlar çıkış yapsın mı? Tekrar bas"; return; }
      try { await api("logout", { all: t.id === "lgOutAll" }); } catch {}
      location.href = "./";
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

  });

  // "Ayarlar'a git" bağlantıları
  document.addEventListener("click", (ev) => {
    const go = ev.target.closest("[data-goto]");
    if (go) { showView(go.dataset.goto); renderAll(); window.scrollTo({ top: 0 }); }
  });

  // ---------- "Emin misin? Tekrar bas" butonları: başka yere basınca eski haline döner ----------
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (b && !b.dataset.confirm) b.dataset.orig = b.innerHTML; // onay durumuna geçmeden önceki hali
    document.querySelectorAll("[data-confirm]").forEach((el) => {
      if (el === b) return;
      el.removeAttribute("data-confirm");
      el.classList.remove("confirm");
      el.removeAttribute("title");
      if (el.dataset.orig != null) el.innerHTML = el.dataset.orig;
    });
  }, true);

  // ---------- Taslaklar: yazılıp gönderilmemiş metinler sekme değişince kaybolmasın ----------
  const DRAFT_KEY = "fitness-drafts";
  let drafts = readJSON(DRAFT_KEY) || {};
  const DRAFT_IDS = ["calText", "chatText-food", "chatText-genel", "chatText-edit"];
  // Yazdıkça kutu uzasın (ekranın yarısına kadar)
  // Yazma kutuları boşken tek satır; yazı alt satıra geçtikçe uzar (en fazla ekranın yarısı, sonra kaydırılır)
  function autoGrow(el) {
    if (!el || el.tagName !== "TEXTAREA" || !(el.classList.contains("chat-input") || el.id === "aiEdit")) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.5);
    const h = el.value ? el.scrollHeight + 2 : 0;
    el.style.height = h ? Math.min(Math.max(h, 48), max) + "px" : "";
    el.style.overflowY = h > max ? "auto" : "hidden";
  }
  // Dolu açılan kutular (ör. kaydı düzenle) da yazının boyunda açılsın
  new MutationObserver(() => {
    document.querySelectorAll("textarea.chat-input, #aiEdit").forEach((el) => { if (el.value && !el.style.height) autoGrow(el); });
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("input", (ev) => autoGrow(ev.target));
  document.addEventListener("input", (ev) => {
    if (!DRAFT_IDS.includes(ev.target.id)) return;
    drafts[ev.target.id] = ev.target.value;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  });
  function clearDraft(id) { delete drafts[id]; localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts)); }
  function restoreDrafts() {
    for (const id of DRAFT_IDS) { const el = $("#" + id); if (el && !el.value && drafts[id]) el.value = drafts[id]; if (el && el.value) autoGrow(el); }
  }

  // ---------- Açık / koyu mod ----------
  const THEME_KEY = "fitness-theme";
  const THEMES = { auto: ["device", "Otomatik"], light: ["sun", "Açık"], dark: ["moon", "Koyu"] };
  const darkMQ = matchMedia("(prefers-color-scheme: dark)");
  // Seçim: "light" / "dark"; kayıt yoksa "auto" (telefonun ya da bilgisayarın ayarı)
  function themeMode() { let t = null; try { t = localStorage.getItem(THEME_KEY); } catch {} return t === "light" || t === "dark" ? t : "auto"; }
  function applyTheme() {
    const mode = themeMode(), t = mode === "auto" ? (darkMQ.matches ? "dark" : "light") : mode;
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]').content = t === "dark" ? "#0f1012" : "#f6f6f4";
    const b = $("#themeBtn");
    b.innerHTML = icon(THEMES[mode][0]);
    b.title = `Görünüm: ${THEMES[mode][1]}`;
    b.setAttribute("aria-label", `Görünüm: ${THEMES[mode][1]}. Değiştir`);
    document.querySelectorAll("[data-theme-set]").forEach((x) => { const on = x.dataset.themeSet === mode; x.classList.toggle("active", on); x.setAttribute("aria-pressed", on); });
  }
  function setTheme(mode) {
    try { mode === "auto" ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, mode); } catch {}
    applyTheme();
  }
  applyTheme();
  // Sağ üstteki düğme sırayla gezer: Otomatik → Açık → Koyu
  $("#themeBtn").addEventListener("click", () => {
    const list = Object.keys(THEMES), mode = list[(list.indexOf(themeMode()) + 1) % list.length];
    setTheme(mode);
    toast(`Görünüm: ${THEMES[mode][1]}`, mode === "auto" ? "Cihazının ayarına uyar" : "");
  });
  document.addEventListener("click", (ev) => { const b = ev.target.closest("[data-theme-set]"); if (b) setTheme(b.dataset.themeSet); });
  darkMQ.addEventListener("change", applyTheme); // otomatikteyken telefonun ayarı değişince anında uyar

  // ---------- Views ----------
  const VIEWS = { plan: "Antrenman", cal: "Kalori", chat: "fitnessAI", edit: "Programı düzenle", settings: "Ayarlar" };

  function showView(v) {
    view = v;
    document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    Object.keys(VIEWS).forEach((k) => ($("#view-" + k).hidden = k !== v));
    document.body.dataset.view = v;
    $("#pageTitle").textContent = VIEWS[v];
    try { localStorage.setItem("fitness-view", v); } catch {}
  }
  function goView(v) {
    if (v === view) return;
    showView(v);
    renderAll();
    window.scrollTo({ top: 0 });
  }
  document.querySelector(".tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (b) goView(b.dataset.view);
  });

  // Kalori'deki haftalık grafiği sola/sağa kaydırınca haftalar arası geç
  let sw = null;
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    sw = e.touches.length === 1 && e.target.closest("#histCard .chart.weekly, #histCard .week-nav") ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (!sw) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    sw = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const next = Math.min(0, histWeek + (dx < 0 ? 1 : -1));
    if (next === histWeek) return;
    histWeek = next;
    $("#histCard").outerHTML = historyHTML();
    $("#histCard .chart.weekly")?.classList.add(dx < 0 ? "swipe-next" : "swipe-prev");
  }, { passive: true });

  function renderAll() {
    queueMicrotask(restoreDrafts);
    renderTabs();
    if (view === "plan") renderPlan();
    if (view === "edit") renderEdit();
    if (view === "cal") renderCal();
    if (view === "settings") renderSettings();
    if (view === "chat") renderChatView();
  }
  // Yenileyince en son açık sekmede kal
  let startView = "plan";
  try { const lv = localStorage.getItem("fitness-view"); if (VIEWS[lv]) startView = lv; } catch {}
  showView(startView);
  renderAll();
  loadRemote();
  syncLoad().then(() => { processQueue(); resumeChats(); fillModels(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadRemote(); resync(); } });
  window.addEventListener("focus", resync);
})();
