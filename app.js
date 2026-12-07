(() => {
  const STORE_KEY = "fitness-log-v1";
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- Storage ----------
  let log = load();
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
  }
  function save(fromSync) {
    localStorage.setItem(STORE_KEY, JSON.stringify(log));
    if (!fromSync) Sync.schedule();
  }
  // entry() her değişiklikten hemen önce çağrılır: güncelleme zamanını işaretle (eşitleme için)
  function entry(date) {
    if (!log[date]) log[date] = { ex: {} };
    log[date].u = Date.now();
    return log[date];
  }
  // Gün bazında birleştir: hangi cihazda daha yeni değiştiyse o kazanır
  function merge(a, b) {
    const out = { ...a };
    for (const [d, e] of Object.entries(b || {})) {
      if (!out[d] || (e?.u || 0) > (out[d].u || 0)) out[d] = e;
    }
    return out;
  }

  // ---------- GitHub Gist eşitleme ----------
  const Sync = (() => {
    const TOKEN_KEY = "fitness-gh-token", GIST_KEY = "fitness-gist-id", FILE = "antrenman-takip.json";
    const API = "https://api.github.com";
    let timer = null, busy = false, again = false;
    let status = { state: "off", msg: "Kapalı" };
    const token = () => localStorage.getItem(TOKEN_KEY);
    const gistId = () => localStorage.getItem(GIST_KEY);
    const enabled = () => !!(token() && gistId());

    async function gh(path, opts = {}) {
      const r = await fetch(API + path, {
        ...opts,
        cache: "no-store",
        headers: { Authorization: "Bearer " + token(), Accept: "application/vnd.github+json", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
      });
      if (r.status === 401) throw new Error("Anahtar geçersiz veya süresi dolmuş");
      if (r.status === 404) throw new Error("Gist bulunamadı / erişim yok");
      if (!r.ok) throw new Error("GitHub hatası " + r.status);
      return r.json();
    }
    function setStatus(state, msg) {
      status = { state, msg };
      const el = document.getElementById("syncDot");
      if (el) { el.className = "sync-dot " + state; el.title = msg; }
      const t = document.getElementById("syncStatus");
      if (t) t.textContent = msg;
    }
    async function readRemote() {
      const g = await gh("/gists/" + gistId());
      const f = g.files?.[FILE];
      if (!f) return {};
      let txt = f.content;
      if (f.truncated) txt = await (await fetch(f.raw_url, { cache: "no-store" })).text();
      try { return JSON.parse(txt || "{}"); } catch { return {}; }
    }
    async function run() {
      if (!enabled()) return;
      if (busy) { again = true; return; }
      busy = true;
      setStatus("busy", "Eşitleniyor…");
      try {
        const remote = await readRemote();
        const merged = merge(log, remote);
        const changedLocal = JSON.stringify(merged) !== JSON.stringify(log);
        const changedRemote = JSON.stringify(merged) !== JSON.stringify(remote);
        if (changedLocal) { log = merged; save(true); renderAll(true, true); }
        if (changedRemote) {
          await gh("/gists/" + gistId(), { method: "PATCH", body: JSON.stringify({ files: { [FILE]: { content: JSON.stringify(log) } } }) });
        }
        setStatus("ok", "Eşitlendi " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }));
      } catch (e) {
        setStatus("err", navigator.onLine ? "Hata: " + e.message : "İnternet yok – sonra eşitlenecek");
      } finally {
        busy = false;
        if (again) { again = false; schedule(500); }
      }
    }
    function schedule(ms = 2500) {
      if (!enabled()) return;
      setStatus("pending", "Değişiklik var…");
      clearTimeout(timer);
      timer = setTimeout(run, ms);
    }
    async function connect(tok) {
      localStorage.setItem(TOKEN_KEY, tok.trim());
      try {
        // Bu hesapta daha önce açılmış eşitleme dosyası var mı? (diğer cihaz)
        let found = null;
        for (let page = 1; page <= 5 && !found; page++) {
          const list = await gh(`/gists?per_page=100&page=${page}`);
          found = list.find((g) => g.files && g.files[FILE]);
          if (list.length < 100) break;
        }
        if (!found) {
          found = await gh("/gists", { method: "POST", body: JSON.stringify({ description: "Antrenman Takip verileri (otomatik)", public: false, files: { [FILE]: { content: JSON.stringify(log) } } }) });
        }
        localStorage.setItem(GIST_KEY, found.id);
        await run();
        return true;
      } catch (e) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(GIST_KEY);
        setStatus("err", "Bağlanamadı: " + e.message);
        return false;
      }
    }
    function disconnect() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(GIST_KEY);
      setStatus("off", "Kapalı");
    }
    window.addEventListener("online", () => schedule(500));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") schedule(300); });
    window.addEventListener("pagehide", () => { if (timer) run(); });
    return { schedule, run, connect, disconnect, enabled, status: () => status };
  })();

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
  const fmtDate = (d) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });

  // ---------- State ----------
  let selected = todayIdx;
  let view = "plan";

  // ---------- Helpers ----------
  function lastValues(exId, beforeDate) {
    const dates = Object.keys(log).filter((d) => d < beforeDate && log[d].ex?.[exId]?.some((s) => s.kg || s.reps)).sort();
    if (!dates.length) return null;
    const d = dates[dates.length - 1];
    return { date: d, sets: log[d].ex[exId] };
  }
  function dayProgress(idx, date) {
    const day = PLAN[idx];
    if (day.rest) return null;
    const e = log[date];
    let total = 0, done = 0;
    day.exercises.forEach((ex) => {
      total += ex.sets;
      done += (e?.ex?.[ex.id] || []).filter((s) => s?.done).length;
    });
    total += 2; // sabah + akşam kardiyo
    if (e?.cardioAM) done++;
    if (e?.cardioPM) done++;
    return { total, done, pct: Math.round((done / total) * 100) };
  }

  // ---------- Day tabs ----------
  function renderTabs() {
    const nav = $("#dayTabs");
    nav.innerHTML = PLAN.map((d, i) => {
      const p = dayProgress(i, iso(dateFor(i)));
      const cls = [i === selected && "active", i === todayIdx && weekOffset === 0 && "today", p && p.done === p.total && "complete"].filter(Boolean).join(" ");
      return `<button class="${cls}" data-i="${i}">${d.short}<small>${d.rest ? "😴" : p.done ? p.pct + "%" : dateFor(i).getDate()}</small></button>`;
    }).join("");
    const w = weekOffset === 0 ? "Bu hafta" : weekOffset === -1 ? "Geçen hafta" : `${weekOffset > 0 ? "+" : ""}${weekOffset} hafta`;
    $("#weekLabel").innerHTML = `<button class="linkbtn" id="wPrev">‹</button> ${w} <button class="linkbtn" id="wNext">›</button>`;
  }
  $("#dayTabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    selected = +b.dataset.i;
    showView("plan");
    renderAll();
    window.scrollTo({ top: 0 });
  });
  $("#weekLabel").addEventListener("click", (e) => {
    if (e.target.id === "wPrev") weekOffset--;
    else if (e.target.id === "wNext") weekOffset++;
    else return;
    renderAll();
  });

  // ---------- Plan view ----------
  function renderPlan() {
    const day = PLAN[selected];
    const d = dateFor(selected);
    const date = iso(d);
    const e = log[date] || { ex: {} };
    const p = dayProgress(selected, date);
    const sec = $("#view-plan");

    if (day.rest) {
      sec.innerHTML = `
        <div class="card rest-day">
          <div class="big">😴</div>
          <h2>${esc(day.day)}: ${esc(day.title)}</h2>
          <p class="muted">${esc(day.sub)}</p>
          <p>Ağırlık antrenmanı ve eğimli kardiyo yok.<br>Bol su, iyi uyku, hafif yürüyüş serbest.</p>
          <p class="muted small">${fmtDate(d)}</p>
        </div>`;
      return;
    }

    let html = `
      <div class="card day-head">
        <div class="date">${fmtDate(d)}</div>
        <h2>${esc(day.title)}</h2>
        <div class="muted">${esc(day.sub)}</div>
        <div class="progress"><div style="width:${p.pct}%"></div></div>
        <div class="muted small" style="margin-top:4px">${p.done}/${p.total} tamamlandı</div>
      </div>
      <div class="card">
        <div class="check-row">
          <input type="checkbox" id="cardioAM" ${e.cardioAM ? "checked" : ""}>
          <label for="cardioAM">Sabah kardiyo<span class="tag">${CARDIO_MORNING}</span></label>
        </div>
      </div>`;

    day.exercises.forEach((ex, i) => {
      const sets = e.ex[ex.id] || [];
      const last = lastValues(ex.id, date);
      const doneCount = sets.filter((s) => s?.done).length;
      const nSets = Math.max(ex.sets, sets.length);
      const unit = ex.unit || "tekrar";
      const yt = "https://www.youtube.com/results?search_query=" + encodeURIComponent(ex.en + " nasıl yapılır");
      let rows = `<div class="set ${ex.noWeight ? "no-weight" : ""} set-head"><span>Set</span>${ex.noWeight ? "" : "<span>kg</span>"}<span>${unit}</span><span></span></div>`;
      for (let s = 0; s < nSets; s++) {
        const v = sets[s] || {};
        const l = last?.sets?.[s];
        rows += `
          <div class="set ${ex.noWeight ? "no-weight" : ""} ${v.done ? "ok" : ""}" data-ex="${ex.id}" data-s="${s}">
            <span class="n">${s + 1}</span>
            ${ex.noWeight ? "" : `<input type="number" inputmode="decimal" step="0.5" min="0" data-f="kg" value="${esc(v.kg)}" placeholder="${l?.kg ? esc(l.kg) : "kg"}" data-last="${esc(l?.kg || "")}">`}
            <input type="number" inputmode="numeric" min="0" data-f="reps" value="${esc(v.reps)}" placeholder="${l?.reps ? esc(l.reps) : esc(ex.reps.replace(/\s*sn/, ""))}" data-last="${esc(l?.reps || "")}">
            <button class="tick" data-act="tick" aria-label="Seti tamamla">✓</button>
          </div>`;
      }
      html += `
        <article class="card ex ${doneCount >= ex.sets ? "done" : ""}" id="ex-${ex.id}">
          <div class="ex-head">
            <div class="ex-num">${doneCount >= ex.sets ? "✓" : i + 1}</div>
            <div class="ex-title"><h3>${esc(ex.tr)}</h3><div class="en">${esc(ex.en)}</div></div>
            <div class="ex-target">${ex.sets} × ${esc(ex.reps)}</div>
          </div>
          <div class="anim" data-act="pause" title="Dokun: durdur / oynat">
            <img src="img/${ex.img}/0.jpg" alt="${esc(ex.tr)} başlangıç" loading="lazy">
            <img class="f1" src="img/${ex.img}/1.jpg" alt="${esc(ex.tr)} bitiş" loading="lazy">
            <span class="badge">${i < 3 ? "Dinlenme 75–90 sn" : "Dinlenme 60 sn"}</span>
          </div>
          <div class="ex-body">
            <p class="ex-desc">${esc(ex.desc)}</p>
            <div class="ex-links">
              <a href="${yt}" target="_blank" rel="noopener">▶ Video</a>
              <a href="#" data-act="zoom" data-img="${ex.img}">⤢ Büyüt</a>
            </div>
            ${last ? `<div class="muted small" style="margin-bottom:6px">Geçen sefer (${new Date(last.date).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}): ${last.sets.filter((s) => s.kg || s.reps).map((s) => (s.kg ? s.kg + "kg×" : "") + (s.reps || "-")).join(", ")}</div>` : ""}
            <div class="sets">${rows}</div>
            <div class="set-actions">
              <button class="linkbtn" data-act="addset" data-ex="${ex.id}">+ Set ekle</button>
              ${nSets > ex.sets ? `<button class="linkbtn" data-act="delset" data-ex="${ex.id}">− Son seti sil</button>` : ""}
            </div>
          </div>
        </article>`;
    });

    html += `
      <div class="card">
        <div class="check-row">
          <input type="checkbox" id="cardioPM" ${e.cardioPM ? "checked" : ""}>
          <label for="cardioPM">${esc(day.eveningLabel || "Akşam kardiyo")} (ağırlıktan sonra)<span class="tag">${CARDIO_EVENING}</span></label>
        </div>
      </div>
      <div class="card">
        <label for="note" class="muted small">Not</label>
        <textarea id="note" rows="2" style="width:100%;margin-top:6px;background:var(--card2);color:var(--text);border:1px solid var(--line);border-radius:9px;padding:8px;font:inherit" placeholder="Nasıl hissettin, ağrı vb.">${esc(e.note || "")}</textarea>
      </div>`;
    sec.innerHTML = html;
  }

  // Inputs
  $("#view-plan").addEventListener("input", (ev) => {
    const t = ev.target;
    const date = iso(dateFor(selected));
    if (t.id === "note") { entry(date).note = t.value; save(); return; }
    const row = t.closest(".set[data-ex]");
    if (!row || !t.dataset.f) return;
    const e = entry(date);
    const arr = (e.ex[row.dataset.ex] ||= []);
    const s = +row.dataset.s;
    arr[s] = { ...(arr[s] || {}), [t.dataset.f]: t.value };
    for (let k = 0; k < arr.length; k++) arr[k] ||= {};
    save();
  });
  $("#view-plan").addEventListener("change", (ev) => {
    const t = ev.target;
    if (!["cardioAM", "cardioPM"].includes(t.id)) return;
    entry(iso(dateFor(selected)))[t.id] = t.checked;
    save();
    renderAll(true);
  });
  $("#view-plan").addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    const date = iso(dateFor(selected));
    if (act === "pause") { el.classList.toggle("paused"); return; }
    if (act === "zoom") {
      ev.preventDefault();
      const lb = $("#lightbox");
      lb.innerHTML = `<div class="anim"><img src="img/${el.dataset.img}/0.jpg" alt=""><img class="f1" src="img/${el.dataset.img}/1.jpg" alt=""><span class="badge right">Kapatmak için dokun</span></div>`;
      lb.hidden = false;
      return;
    }
    const exId = el.dataset.ex || el.closest(".set")?.dataset.ex;
    const day = PLAN[selected];
    const exIdx = day.exercises.findIndex((x) => x.id === exId);
    const ex = day.exercises[exIdx];
    const e = entry(date);
    const arr = (e.ex[exId] ||= []);
    if (act === "tick") {
      const row = el.closest(".set");
      const s = +row.dataset.s;
      const cur = arr[s] || {};
      // boşsa placeholder'daki (geçen seferki) değeri kullan
      if (!cur.done) {
        row.querySelectorAll("input[data-f]").forEach((inp) => {
          if (!inp.value && inp.dataset.last) cur[inp.dataset.f] = inp.dataset.last;
        });
      }
      cur.done = !cur.done;
      arr[s] = cur;
      for (let k = 0; k < arr.length; k++) arr[k] ||= {};
      save();
      if (cur.done) startTimer(exIdx < 3 ? 90 : 60, ex.tr);
      renderAll(true);
    } else if (act === "addset") {
      const n = Math.max(ex.sets, arr.length);
      for (let k = 0; k <= n; k++) arr[k] ||= {};
      save(); renderAll(true);
    } else if (act === "delset") {
      const n = Math.max(ex.sets, arr.length);
      arr.length = Math.min(arr.length, n - 1);
      save(); renderAll(true);
    }
  });
  $("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });

  // ---------- Timer ----------
  let timerEnd = 0, timerInt = null;
  function startTimer(sec, label) {
    timerEnd = Date.now() + sec * 1000;
    $("#timerLabel").textContent = "Dinlenme · " + label;
    $("#timer").hidden = false;
    $("#timer").classList.remove("over");
    clearInterval(timerInt);
    tick();
    timerInt = setInterval(tick, 250);
  }
  let buzzed = false;
  function tick() {
    const left = Math.round((timerEnd - Date.now()) / 1000);
    const a = Math.abs(left);
    $("#timerTime").textContent = (left < 0 ? "+" : "") + Math.floor(a / 60) + ":" + pad(a % 60);
    if (left <= 0) {
      $("#timer").classList.add("over");
      $("#timerLabel").textContent = "Sıradaki set!";
      if (!buzzed) { buzzed = true; navigator.vibrate?.([200, 100, 200]); beep(); }
    } else buzzed = false;
  }
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
      o.start(); o.stop(ctx.currentTime + 0.35);
    } catch {}
  }
  $("#timerAdd").onclick = () => { timerEnd += 15000; $("#timer").classList.remove("over"); tick(); };
  $("#timerStop").onclick = () => { clearInterval(timerInt); $("#timer").hidden = true; };

  // ---------- History ----------
  const dayIdxOf = (dateStr) => (new Date(dateStr + "T12:00:00").getDay() + 6) % 7;
  const exById = Object.fromEntries(PLAN.flatMap((d) => d.exercises.map((x) => [x.id, x])));

  function renderHistory() {
    const dates = Object.keys(log).filter((d) => {
      const e = log[d];
      return e.cardioAM || e.cardioPM || e.note || Object.values(e.ex || {}).some((a) => a.some((s) => s && (s.kg || s.reps || s.done)));
    }).sort().reverse();

    const st = Sync.status();
    let html = `
      <div class="card" id="syncCard">
        <h2>📱⇄💻 Telefon – PC eşitleme</h2>
        ${Sync.enabled() ? `
          <p><span class="sync-dot ${st.state}"></span> <span id="syncStatus">${esc(st.msg)}</span></p>
          <p class="muted small">Açık. Girdiğin her şey birkaç saniye içinde GitHub hesabındaki gizli dosyaya kaydedilir; diğer cihazda site açılınca otomatik gelir.</p>
          <div class="btn-row">
            <button class="btn primary" id="syncNow">⟳ Şimdi eşitle</button>
            <button class="btn danger" id="syncOff">Bu cihazda kapat</button>
          </div>` : `
          <p class="muted small">Her cihazda <b>bir kere</b> yapılır (telefonda ve PC'de aynı anahtarı gir):</p>
          <ol class="rules small">
            <li><a href="https://github.com/settings/tokens/new?scopes=gist&description=Antrenman%20Takip" target="_blank" rel="noopener">Buraya tıkla</a> → GitHub'a giriş yap.</li>
            <li>"Expiration" kısmında <b>No expiration</b> seç (yoksa süre bitince tekrar girmen gerekir). "gist" kutusu işaretli gelir, başka bir şeye dokunma.</li>
            <li>En alttaki <b>Generate token</b>'a bas, çıkan <code>ghp_…</code> ile başlayan anahtarı kopyala.</li>
            <li>Aşağıya yapıştırıp <b>Bağlan</b>'a bas. Anahtarı bir yere not et, diğer cihazda da aynısını gireceksin.</li>
          </ol>
          <div class="btn-row">
            <input id="tokenInput" type="password" autocomplete="off" placeholder="ghp_..." style="flex:1;min-width:0;background:var(--card2);color:var(--text);border:1px solid var(--line);border-radius:9px;padding:9px;font:inherit">
            <button class="btn primary" id="syncConnect">Bağlan</button>
          </div>
          ${st.state === "err" ? `<p style="color:var(--danger)" class="small">${esc(st.msg)}</p>` : ""}`}
      </div>
      <div class="card">
        <h2>Yedekle / Geri yükle</h2>
        <p class="muted small">${Sync.enabled() ? "Eşitleme açık olsa da arada bir yedek dosyası indirmek iyi olur." : "Eşitleme kapalıyken veriler sadece bu tarayıcıda tutulur. Telefon değiştirmeden veya tarayıcı verisini silmeden önce yedek al."}</p>
        <div class="btn-row">
          <button class="btn primary" id="exportBtn">⬇ Yedek indir</button>
          <label class="btn">⬆ Yedek yükle<input type="file" id="importFile" accept="application/json" hidden></label>
        </div>
      </div>`;
    if (!dates.length) html += `<div class="card muted">Henüz kayıt yok. Program sekmesinden ilk antrenmanını gir 💪</div>`;

    // Hareket bazında en iyi kilolar
    const best = {};
    for (const d of Object.keys(log)) for (const [id, arr] of Object.entries(log[d].ex || {})) for (const s of arr) {
      const kg = parseFloat(s?.kg);
      if (kg && (!best[id] || kg > best[id].kg)) best[id] = { kg, date: d };
    }
    const bestRows = Object.entries(best).filter(([id]) => exById[id]);
    if (bestRows.length) {
      html += `<div class="card hist-item"><details><summary><b>🏆 En yüksek kilolar</b><span class="muted">${bestRows.length} hareket</span></summary><table>${
        bestRows.map(([id, b]) => `<tr><td>${esc(exById[id].tr)}</td><td>${b.kg} kg</td></tr>`).join("")
      }</table></details></div>`;
    }

    for (const d of dates) {
      const e = log[d];
      const di = dayIdxOf(d);
      const p = dayProgress(di, d);
      let vol = 0;
      const rows = Object.entries(e.ex || {}).filter(([id, a]) => exById[id] && a.some((s) => s && (s.kg || s.reps))).map(([id, a]) => {
        a.forEach((s) => { vol += (parseFloat(s?.kg) || 0) * (parseFloat(s?.reps) || 0); });
        return `<tr><td>${esc(exById[id].tr)}</td><td>${a.filter((s) => s && (s.kg || s.reps)).map((s) => (s.kg ? s.kg + "×" : "") + (s.reps || "-")).join(", ")}</td></tr>`;
      }).join("");
      html += `
        <div class="card hist-item"><details>
          <summary>
            <span><b>${new Date(d + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" })}</b><br><span class="muted small">${esc(PLAN[di].title)}</span></span>
            <span class="muted small" style="text-align:right">${p ? p.pct + "%" : ""}<br>${vol ? Math.round(vol).toLocaleString("tr-TR") + " kg hacim" : ""}</span>
          </summary>
          <table>
            ${rows}
            <tr><td>Kardiyo</td><td>${e.cardioAM ? "Sabah ✓" : "Sabah –"} · ${e.cardioPM ? "Akşam ✓" : "Akşam –"}</td></tr>
            ${e.note ? `<tr><td>Not</td><td>${esc(e.note)}</td></tr>` : ""}
          </table>
          <div style="margin-top:10px"><button class="btn danger" data-del="${d}">Bu günü sil</button></div>
        </details></div>`;
    }
    $("#view-history").innerHTML = html;
  }
  $("#view-history").addEventListener("click", async (ev) => {
    if (ev.target.id === "syncConnect") {
      const tok = $("#tokenInput").value.trim();
      if (!tok) return;
      ev.target.disabled = true; ev.target.textContent = "Bağlanıyor…";
      await Sync.connect(tok);
      renderAll();
      return;
    }
    if (ev.target.id === "syncNow") { Sync.run(); return; }
    if (ev.target.id === "syncOff") {
      const b = ev.target;
      if (b.dataset.confirm) { Sync.disconnect(); renderAll(); }
      else { b.dataset.confirm = "1"; b.textContent = "Emin misin? Tekrar bas (veriler silinmez)"; }
      return;
    }
    if (ev.target.id === "exportBtn") {
      const blob = new Blob([JSON.stringify(log, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `antrenman-yedek-${iso(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    const del = ev.target.dataset.del;
    if (del) {
      const btn = ev.target;
      if (btn.dataset.confirm) { log[del] = { ex: {}, u: Date.now() }; save(); renderAll(); }
      else { btn.dataset.confirm = "1"; btn.textContent = "Emin misin? Tekrar bas"; }
    }
  });
  $("#view-history").addEventListener("change", async (ev) => {
    if (ev.target.id !== "importFile") return;
    const f = ev.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (typeof data !== "object" || Array.isArray(data)) throw 0;
      const now = Date.now();
      for (const d of Object.keys(data)) if (data[d] && typeof data[d] === "object") data[d].u = Math.max(data[d].u || 0, now);
      log = merge(log, data);
      save(); renderAll();
    } catch { ev.target.closest(".card").insertAdjacentHTML("beforeend", `<p style="color:var(--danger)">Dosya okunamadı.</p>`); }
  });

  // ---------- Views ----------
  function showView(v) {
    view = v;
    document.querySelectorAll(".views button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    ["plan", "history", "rules"].forEach((k) => ($("#view-" + k).hidden = k !== v));
  }
  document.querySelector(".views").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (!b) return;
    showView(b.dataset.view);
    renderAll();
  });

  // Eşitlemeden gelen yenileme, kullanıcı o an bir kutuya yazıyorsa yazmayı bölmesin
  let deferred = false;
  function renderAll(keepScroll, fromSync) {
    const a = document.activeElement;
    if (fromSync && a && a.matches("input, textarea") && a.closest("main")) {
      deferred = true;
      renderTabs();
      return;
    }
    const y = window.scrollY;
    renderTabs();
    if (view === "plan") renderPlan();
    if (view === "history") renderHistory();
    if (keepScroll) window.scrollTo({ top: y });
  }
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (deferred && !(a && a.matches("input, textarea"))) { deferred = false; renderAll(true); }
    }, 50);
  });
  renderAll();
  if (Sync.enabled()) Sync.run();
  document.getElementById("syncDot")?.addEventListener("click", () => { showView("history"); renderAll(); window.scrollTo({ top: 0 }); });
})();
