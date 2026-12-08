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
  const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(log));
  let stored = readJSON(PROG_KEY) || { text: DEFAULT_PROGRAM, imgs: {} };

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
  const imgSrc = (id, f) => (LOCAL_IMGS.has(id) ? `img/${id}/${f}.jpg` : RAW + encodeURIComponent(id) + `/${f}.jpg`);

  let PROGRAM = parseProgram(stored.text);
  if (PROGRAM.errors.length) { stored = { text: DEFAULT_PROGRAM, imgs: {} }; PROGRAM = parseProgram(DEFAULT_PROGRAM); }

  // ---------- GitHub: program.json ----------
  const API = `https://api.github.com/repos/${REPO}/contents/${PROGRAM_FILE}`;
  const token = () => localStorage.getItem(TOKEN_KEY);
  const b64 = (str) => { const b = new TextEncoder().encode(str); let s = ""; b.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
  function useProgram(p) {
    const res = parseProgram(p.text || "");
    if (res.errors.length) return false;
    const editUntouched = !$("#progText") || $("#progText").value === stored.text;
    stored = { text: p.text, imgs: p.imgs || {}, savedAt: p.savedAt || 0 };
    PROGRAM = res;
    localStorage.setItem(PROG_KEY, JSON.stringify(stored));
    if (editUntouched) { draftImgs = { ...stored.imgs }; if ($("#progText")) $("#progText").value = stored.text; }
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
    if (p.text === stored.text && JSON.stringify(p.imgs || {}) === JSON.stringify(stored.imgs)) return;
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
  let pickFor = null; // görseli değiştirilen hareketin İngilizce adı
  function renderEdit() {
    const sec = $("#view-edit");
    if (!$("#progText")) {
      sec.innerHTML = `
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
        <div id="progPrev"></div>
        <div class="card" id="ghCard"></div>`;
      $("#progText").value = stored.text;
    }
    renderGh();
  }
  function renderGh() {
    const box = $("#ghCard");
    if (!box) return;
    box.innerHTML = token() ? `
      <h2>GitHub bağlantısı</h2>
      <p class="small"><span class="good">● Bağlı.</span> Kaydet'e basınca program GitHub'daki <code>${PROGRAM_FILE}</code> dosyasına yazılır; telefonun önbelleği silinse de kaybolmaz.</p>
      <button class="btn" id="ghOff">Bu cihazda bağlantıyı kaldır</button>` : `
      <h2>GitHub bağlantısı</h2>
      <p class="small">Programın GitHub'a kaydedilmesi için <b>bir kere</b> anahtar gir. Anahtarı bir yere not et: önbelleği silersen sadece anahtar gider (program GitHub'da kalır), tekrar girmen yeter.</p>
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
  $("#view-edit").addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.id === "progPreview") { pickFor = null; renderPreview(); msg(""); return; }
    if (t.id === "progSave") {
      const res = renderPreview();
      if (res.errors.length) { msg("Kaydedilmedi: önce hataları düzelt.", "bad"); return; }
      const p = { text: $("#progText").value, imgs: draftImgs, savedAt: Date.now() };
      useProgram(p);
      // eski programdan kalan off günü seçimlerini sıfırla: yeni programın OFF günü geçerli olsun
      for (const k of Object.keys(log)) if (k.startsWith("w:")) delete log[k];
      save();
      renderTabs();
      if (!token()) { msg("Sadece bu telefona kaydedildi. Kalıcı olması için aşağıdan GitHub'a bağlan, sonra tekrar Kaydet'e bas.", "bad"); return; }
      t.disabled = true;
      msg("GitHub'a kaydediliyor…");
      pushProgram(p)
        .then(() => msg("✓ GitHub'a kaydedildi. Program sekmesinde yeni program görünüyor.", "good"))
        .catch((e) => msg("Bu telefona kaydedildi ama GitHub'a kaydedilemedi: " + e.message, "bad"))
        .finally(() => { t.disabled = false; });
      return;
    }
    if (t.id === "ghConnect") {
      const v = $("#ghToken").value.trim();
      if (!v) return;
      localStorage.setItem(TOKEN_KEY, v);
      t.disabled = true; t.textContent = "Kontrol…";
      gh(`https://api.github.com/repos/${REPO}`).then((r) => r.json()).then((j) => {
        if (!j.permissions?.push) throw new Error("Anahtarın bu depoya yazma izni yok (Contents: Read and write seçili mi?)");
        renderGh();
        msg("✓ GitHub'a bağlandı. Şimdi Kaydet'e basınca program GitHub'a yazılır.", "good");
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
      renderGh();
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

  // ---------- Views ----------
  const VIEWS = { plan: "Antrenman", edit: "Programı düzenle", rules: "Bilgi" };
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
  }
  $("#todayLabel").textContent = "Bugün, " + today.toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
  showView("plan");
  renderAll();
  loadRemote();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") loadRemote(); });
})();
