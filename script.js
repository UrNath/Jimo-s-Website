(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const audio = $("audio");
  const rawAudio = $("audio-raw");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let tracks = [];
  let current = -1;
  let filter = "All";
  let mixedOn = true;           // A/B state: true = mixed, false = raw/before
  const peaksCache = new Map(); // track index -> Float32Array of peaks (0..1)
  const durCache = new Map();

  const css = getComputedStyle(document.documentElement);
  const C = {
    signal: css.getPropertyValue("--signal").trim() || "#7CFFB2",
    dim: css.getPropertyValue("--line").trim() || "#1E3A2A",
    peak: css.getPropertyValue("--peak").trim() || "#FFB547",
    muted: "#5A4A80",
  };

  const BARS = ["#F4F1FA", "#FFEE00", "#00FFE9", "#22F25A", "#FF00FF", "#FF2A2A", "#2A4DFF"];
  const ROLE = { Title: "#00FFE9", Stage: "#FFEE00", Boss: "#FF2A2A" };
  const roleColor = (g) => ROLE[g] || C.signal;

  // =========================================================
  // Track covers: a TV test card per track, drawn on a canvas.
  // Bar order + circle are seeded from the title; the scope line is
  // the track's own waveform once it has been decoded.
  // =========================================================
  const coverCache = new Map();
  function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function coverFor(i) {
    const t = tracks[i];
    if (t.cover) return t.cover;
    const key = `${i}:${peaksCache.get(i) ? 1 : 0}`;
    if (coverCache.has(key)) return coverCache.get(key);
    const S = 320, cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    const r = rng(hash(t.title));
    const accent = roleColor(t.genre);
    const off = Math.floor(r() * 7);
    const topH = S * 0.54, bw = S / 7;

    g.fillStyle = "#0D0916"; g.fillRect(0, 0, S, S);
    const flip = r() > 0.5;  // some cards run the bars backwards
    for (let k = 0; k < 7; k++) { g.fillStyle = BARS[((flip ? 6 - k : k) + off) % 7]; g.fillRect(k * bw, 0, Math.ceil(bw), topH); }
    for (let k = 0; k < 7; k++) { g.fillStyle = k % 2 ? "#0D0916" : BARS[(6 - k + off) % 7]; g.fillRect(k * bw, topH, Math.ceil(bw), S * 0.06); }

    // test-card circle
    g.lineWidth = 7; g.strokeStyle = "rgba(13,9,22,.85)";
    g.beginPath(); g.arc(S * (0.3 + r() * 0.4), topH * (0.42 + r() * 0.18), S * (0.14 + r() * 0.14), 0, Math.PI * 2); g.stroke();

    // scope panel with the track's waveform
    const peaks = peaksCache.get(i);
    const midY = S * 0.8, amp = S * 0.12, freqK = 0.25 + r() * 0.35;
    g.strokeStyle = accent; g.lineWidth = 2; g.shadowColor = accent; g.shadowBlur = 8;
    g.beginPath();
    for (let x = 0; x <= S; x += 2) {
      const v = peaks ? peaks[Math.floor((x / S) * (peaks.length - 1))] : 0.35;
      const y = midY + Math.sin(x * freqK + off) * v * amp;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke(); g.shadowBlur = 0;

    // labels
    g.font = '500 15px "JetBrains Mono", monospace';
    g.fillStyle = "#A99BC2";
    g.fillText(`CH ${String(i + 1).padStart(2, "0")}`, 14, S - 14);
    g.fillStyle = accent; g.textAlign = "right";
    g.fillText(String(t.genre).toUpperCase(), S - 14, S - 14);

    // scanlines + vignette
    g.fillStyle = "rgba(0,0,0,.16)";
    for (let y = 0; y < S; y += 3) g.fillRect(0, y, S, 1);
    const vg = g.createRadialGradient(S / 2, S / 2, S * 0.35, S / 2, S / 2, S * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.45)");
    g.fillStyle = vg; g.fillRect(0, 0, S, S);

    const url = cv.toDataURL("image/png");
    coverCache.set(key, url);
    return url;
  }

  function refreshCover(i) {
    const img = document.querySelector(`.channel[data-index="${i}"] .ch-play img`);
    if (img) img.src = coverFor(i);
    if (i === current) $("pl-cover").src = coverFor(i);
  }

  const fmt = (s) => {
    if (!isFinite(s) || s < 0) return "0:00";
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  };
  const isPlaying = () => !audio.paused && !audio.ended;
  const hasRaw = () => current >= 0 && !!tracks[current].raw;

  // =========================================================
  // Data
  // =========================================================
  async function load() {
    try {
      const [res, waves] = await Promise.all([
        fetch("data/tracks.json", { cache: "no-cache" }),
        fetch("data/peaks.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      tracks = await res.json();
      // waveforms + durations are precomputed, so no audio is downloaded until someone presses play
      tracks.forEach((t, i) => {
        const w = waves[t.file];
        if (!w) return;
        peaksCache.set(i, Float32Array.from(w.peaks, (v) => v / 255));
        durCache.set(i, w.duration);
      });
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch (e) {
      tracks = [];
    }
    const genres = [...new Set(tracks.map((t) => t.genre))];
    countUp($("stat-tracks"), tracks.length);
    countUp($("stat-genres"), genres.length);
    renderMarquee(genres);
    renderChips(genres);
    renderChannels();
    if (tracks.length) select(0, false);
  }

  function countUp(el, to) {
    if (reduceMotion.matches || to === 0) { el.textContent = to; return; }
    const start = performance.now();
    const dur = 900;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function renderMarquee(genres) {
    const words = ["Title themes", "Stage tracks", "Boss fights", "Made in FL Studio", "Every note readable", "Jimowtous"];
    const set = words.map((w) => `<span>${escapeHtml(w)}</span>`).join("");
    $("marquee").innerHTML = set + set; // duplicated for seamless loop
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // =========================================================
  // Genre chips
  // =========================================================
  function renderChips(genres) {
    const wrap = $("chips");
    wrap.innerHTML = "";
    ["All", ...genres].forEach((g) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = g;
      b.setAttribute("aria-pressed", String(g === filter));
      b.addEventListener("click", () => {
        filter = g;
        wrap.querySelectorAll(".chip").forEach((c) =>
          c.setAttribute("aria-pressed", String(c.textContent === g))
        );
        renderChannels();
      });
      wrap.appendChild(b);
    });
  }

  // =========================================================
  // Channels (track list with real waveforms)
  // =========================================================
  const svgPlay = '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const svgPause = '<svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';

  function renderChannels() {
    const list = $("channels");
    list.innerHTML = "";
    const visible = tracks
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => filter === "All" || t.genre === filter);

    if (!visible.length) {
      list.innerHTML = '<li class="empty">No tracks yet.</li>';
      return;
    }

    visible.forEach(({ t, i }, n) => {
      const li = document.createElement("li");
      li.className = "channel" + (i === current ? " active" : "");
      li.dataset.index = i;
      li.style.setProperty("--i", n);

      li.innerHTML = `
        <span class="ch-num">${String(i + 1).padStart(2, "0")}</span>
        <button class="ch-play" type="button" aria-label="Play ${escapeHtml(t.title)}, ${escapeHtml(t.genre)}">
          <img src="${coverFor(i)}" alt="" width="56" height="56" decoding="async">
          ${svgPlay}${svgPause}
        </button>
        <div class="ch-meta">
          <p class="ch-title">${escapeHtml(t.title)}</p>
          <p class="ch-genre"><span class="ch-role" style="--role:${roleColor(t.genre)}">${escapeHtml(t.genre)}</span>${t.note ? ` · ${escapeHtml(t.note)}` : ""}${t.raw ? '<span class="ch-ab">· A/B</span>' : ""}</p>
        </div>
        <div class="ch-wave" role="slider" tabindex="0" aria-label="Seek in ${escapeHtml(t.title)}"
             aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0:00">
          <canvas></canvas>
        </div>
        <span class="ch-dur">${durCache.has(i) ? fmt(durCache.get(i)) : "–:––"}</span>`;

      li.querySelector(".ch-play").addEventListener("click", () => {
        if (i === current) toggle();
        else select(i, true);
      });

      const wave = li.querySelector(".ch-wave");
      wave.addEventListener("click", (e) => {
        const r = wave.getBoundingClientRect();
        seekTrackTo(i, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
      });
      wave.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
        e.preventDefault();
        e.stopPropagation();
        const d = durCache.get(i) || audio.duration || 0;
        if (!d) return;
        const now = i === current ? audio.currentTime : 0;
        let t2 = now;
        if (e.key === "ArrowLeft") t2 = now - 5;
        if (e.key === "ArrowRight") t2 = now + 5;
        if (e.key === "Home") t2 = 0;
        if (e.key === "End") t2 = d - 1;
        seekTrackTo(i, Math.min(1, Math.max(0, t2 / d)));
      });

      list.appendChild(li);
      waveObserver.observe(li);
    });
    drawAllWaves();
  }

  // draw waveforms when a channel scrolls near view (from data/peaks.json, no audio fetch)
  const waveObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      waveObserver.unobserve(en.target);
      drawWave(Number(en.target.dataset.index));
    });
  }, { rootMargin: "200px" });

  // Fallback for a track missing from data/peaks.json: decode it only once it is
  // actually being played (the browser is downloading it at that point anyway).

  const pending = new Map();
  function ensurePeaks(i) {
    if (peaksCache.has(i)) return Promise.resolve();
    if (pending.has(i)) return pending.get(i);
    const p = (async () => {
      try {
        const buf = await (await fetch(tracks[i].file)).arrayBuffer();
        const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        const decoded = await new Ctx(1, 1, 44100).decodeAudioData(buf);
        peaksCache.set(i, computePeaks(decoded, 400));
        durCache.set(i, decoded.duration);
        const durEl = document.querySelector(`.channel[data-index="${i}"] .ch-dur`);
        if (durEl) durEl.textContent = fmt(decoded.duration);
        drawWave(i);
        refreshCover(i);
      } catch (e) {
        peaksCache.set(i, null); // draw a flat line on failure
      }
    })();
    pending.set(i, p);
    return p;
  }

  function computePeaks(buffer, n) {
    const ch = buffer.getChannelData(0);
    const block = Math.floor(ch.length / n) || 1;
    const out = new Float32Array(n);
    let max = 0;
    for (let b = 0; b < n; b++) {
      let sum = 0;
      const start = b * block;
      for (let j = 0; j < block; j += 4) {
        const v = ch[start + j] || 0;
        sum += v * v;
      }
      out[b] = Math.sqrt(sum / (block / 4));
      if (out[b] > max) max = out[b];
    }
    if (max > 0) for (let b = 0; b < n; b++) out[b] /= max;
    return out;
  }

  function drawWave(i) {
    const host = document.querySelector(`.channel[data-index="${i}"] .ch-wave`);
    if (!host) return;
    const canvas = host.querySelector("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const peaks = peaksCache.get(i);
    const barW = 3, gap = 2;
    const bars = Math.max(8, Math.floor(w / (barW + gap)));
    const active = i === current;
    const d = audio.duration || durCache.get(i) || 0;
    const progress = active && d ? audio.currentTime / d : 0;
    const raw = active && !mixedOn;

    for (let b = 0; b < bars; b++) {
      let v = 0.08;
      if (peaks) {
        const idx = Math.floor((b / bars) * peaks.length);
        v = Math.max(0.06, peaks[idx]);
      } else if (peaks === undefined) {
        v = 0.12 + 0.06 * Math.sin(b * 0.6); // loading shimmer shape
      }
      const bh = Math.max(2, v * (h - 4));
      const x = b * (barW + gap);
      const played = b / bars < progress;
      ctx.fillStyle = played ? (raw ? C.peak : C.signal) : (active ? C.muted : C.dim);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, (h - bh) / 2, barW, bh, 1.5);
      else ctx.rect(x, (h - bh) / 2, barW, bh);
      ctx.fill();
    }

    if (active) {
      host.setAttribute("aria-valuenow", Math.round(progress * 100));
      host.setAttribute("aria-valuetext", `${fmt(audio.currentTime)} of ${fmt(d)}`);
    }
  }

  function drawAllWaves() {
    document.querySelectorAll(".channel").forEach((el) => drawWave(Number(el.dataset.index)));
  }

  function seekTrackTo(i, frac) {
    if (i !== current) select(i, false);
    if (audio.duration) setTime(frac * audio.duration);
    else audio.addEventListener("loadedmetadata", () => setTime(frac * audio.duration), { once: true });
    play();
  }

  function markActive() {
    document.querySelectorAll(".channel").forEach((el) => {
      const on = Number(el.dataset.index) === current;
      el.classList.toggle("active", on);
      const btn = el.querySelector(".ch-play");
      on ? btn.setAttribute("aria-current", "true") : btn.removeAttribute("aria-current");
    });
    drawAllWaves();
  }

  // =========================================================
  // Audio graph (Web Audio) — created on first user gesture
  // =========================================================
  let actx = null, analyser = null, gMix = null, gRaw = null, freq = null, wave = null;

  function ensureGraph() {
    if (actx) { if (actx.state === "suspended") actx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      actx = new Ctx();
      analyser = actx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.82;
      gMix = actx.createGain();
      gRaw = actx.createGain();
      actx.createMediaElementSource(audio).connect(gMix);
      actx.createMediaElementSource(rawAudio).connect(gRaw);
      gMix.connect(analyser);
      gRaw.connect(analyser);
      analyser.connect(actx.destination);
      freq = new Uint8Array(analyser.frequencyBinCount);
      wave = new Uint8Array(analyser.fftSize);
      applyAB(true);
    } catch (e) {
      actx = null; analyser = null;
    }
  }

  // =========================================================
  // Player
  // =========================================================
  function select(i, autoplay) {
    const t = tracks[i];
    if (!t) return;
    const wasPlaying = isPlaying();
    current = i;
    audio.src = t.file;
    if (t.raw) rawAudio.src = t.raw;
    else rawAudio.removeAttribute("src");
    $("ab").hidden = !t.raw;
    if (!t.raw) { mixedOn = true; updateABUi(); }

    $("pl-title").textContent = t.title;
    $("pl-genre").textContent = t.genre;
    $("pl-cover").src = coverFor(i);
    $("pl-cover").alt = `Cover art for ${t.title}`;
    $("hero-now").textContent = t.title;

    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: "Jimowtous", album: t.genre,
        artwork: [{ src: coverFor(i), sizes: "320x320", type: "image/png" }],
      });
    }
    updateProgress();
    markActive();
    if (autoplay || wasPlaying) play();
  }

  function play() {
    if (current < 0 && tracks.length) select(0, false);
    ensureGraph();
    audio.play().catch(() => {});
    if (hasRaw()) {
      rawAudio.currentTime = audio.currentTime;
      rawAudio.play().catch(() => {});
    }
  }
  function pause() {
    audio.pause();
    rawAudio.pause();
  }
  function toggle() { isPlaying() ? pause() : play(); }
  function step(d) {
    if (!tracks.length) return;
    select((current + d + tracks.length) % tracks.length, true);
  }
  function setTime(t) {
    audio.currentTime = t;
    if (hasRaw()) rawAudio.currentTime = t;
  }

  function setPlaying(on) {
    body.classList.toggle("is-playing", on);
    const label = on ? "Pause" : "Play";
    $("pl-play").setAttribute("aria-label", label);
    $("hero-play").setAttribute("aria-label", on ? "Pause the reel" : "Play the reel");
    document.querySelector(".hero-play-label").textContent = on ? "Pause" : "Play the reel";
    if (on) startLoop();
  }

  function updateProgress() {
    const d = audio.duration || durCache.get(current) || 0;
    const p = d ? (audio.currentTime / d) * 100 : 0;
    const seek = $("pl-seek");
    if (!seek.dataset.dragging) seek.value = Math.round(p * 10);
    seek.style.setProperty("--p", p + "%");
    $("pl-cur").textContent = fmt(audio.currentTime);
    $("pl-dur").textContent = fmt(d);
    if (d && current >= 0 && !durCache.has(current)) durCache.set(current, d);
  }

  // ---------- A/B (before / after) ----------
  function applyAB(instant) {
    if (!gMix || !gRaw) return;
    const now = actx.currentTime;
    const tc = instant ? 0.001 : 0.03; // ~100ms equal-ish crossfade
    gMix.gain.setTargetAtTime(mixedOn ? 1 : 0, now, tc);
    gRaw.gain.setTargetAtTime(mixedOn ? 0 : 1, now, tc);
  }
  function updateABUi() {
    $("ab-switch").setAttribute("aria-checked", String(mixedOn));
    $("ab-label").textContent = mixedOn ? "Mixed" : "Before";
    $("ab").classList.toggle("raw", !mixedOn);
  }
  function toggleAB() {
    if (!hasRaw()) return;
    mixedOn = !mixedOn;
    // without Web Audio, fall back to element volume
    if (!gMix) { audio.volume = mixedOn ? 1 : 0; rawAudio.volume = mixedOn ? 0 : 1; }
    applyAB(false);
    updateABUi();
    drawWave(current);
  }
  $("ab-switch").addEventListener("click", toggleAB);

  // keep the raw stem locked to the mix
  audio.addEventListener("timeupdate", () => {
    updateProgress();
    if (hasRaw() && !rawAudio.paused && Math.abs(rawAudio.currentTime - audio.currentTime) > 0.06) {
      rawAudio.currentTime = audio.currentTime;
    }
    if (!loopRunning) drawWave(current);
  });

  $("pl-play").addEventListener("click", toggle);
  $("hero-play").addEventListener("click", toggle);
  $("pl-prev").addEventListener("click", () => step(-1));
  $("pl-next").addEventListener("click", () => step(1));

  const seek = $("pl-seek");
  seek.addEventListener("input", () => {
    seek.dataset.dragging = "1";
    if (audio.duration) setTime((seek.value / 1000) * audio.duration);
  });
  seek.addEventListener("change", () => delete seek.dataset.dragging);

  audio.addEventListener("play", () => {
    setPlaying(true);
    if (current >= 0 && !peaksCache.has(current)) ensurePeaks(current);
  });
  audio.addEventListener("pause", () => { setPlaying(false); rawAudio.pause(); });
  audio.addEventListener("loadedmetadata", () => { updateProgress(); drawWave(current); });
  audio.addEventListener("ended", () => step(1));

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", play);
    navigator.mediaSession.setActionHandler("pause", pause);
    navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
  }

  // ---------- Keyboard shortcuts ----------
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || e.target.isContentEditable) return;
    const onControl = tag === "button" || tag === "a" || e.target.getAttribute("role") === "slider";
    if (e.code === "Space" && tag !== "button" && tag !== "a") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight" && !onControl) { step(1); }
    else if (e.key === "ArrowLeft" && !onControl) { step(-1); }
    else if (e.key === "b" || e.key === "B") { toggleAB(); }
  });

  // =========================================================
  // Visuals: hero spectrum, wordmark lift, VU meter
  // =========================================================
  const heroCanvas = $("hero-viz");
  const hctx = heroCanvas.getContext("2d");
  const vu = $("vu");
  const vctx = vu.getContext("2d");
  const letters = [...document.querySelectorAll(".wordmark span")];
  let heroVisible = true;
  let loopRunning = false;
  let idleT = 0;
  let smooth = new Float32Array(96);
  let vuPeak = 0;

  function sizeHero() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    heroCanvas.width = Math.round(heroCanvas.clientWidth * dpr);
    heroCanvas.height = Math.round(heroCanvas.clientHeight * dpr);
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vdpr = dpr;
    vu.width = 36 * vdpr; vu.height = 44 * vdpr;
    vctx.setTransform(vdpr, 0, 0, vdpr, 0, 0);
  }

  // log-spaced bands from the analyser
  function readBands(n) {
    const out = new Float32Array(n);
    if (!analyser) return out;
    analyser.getByteFrequencyData(freq);
    const nyq = actx.sampleRate / 2;
    const minF = 30, maxF = 16000;
    for (let b = 0; b < n; b++) {
      const f0 = minF * Math.pow(maxF / minF, b / n);
      const f1 = minF * Math.pow(maxF / minF, (b + 1) / n);
      const i0 = Math.floor((f0 / nyq) * freq.length);
      const i1 = Math.max(i0 + 1, Math.floor((f1 / nyq) * freq.length));
      let m = 0;
      for (let i = i0; i < i1; i++) if (freq[i] > m) m = freq[i];
      out[b] = m / 255;
    }
    return out;
  }

  function drawHero(bands, live) {
    const w = heroCanvas.clientWidth, h = heroCanvas.clientHeight;
    hctx.clearRect(0, 0, w, h);
    const n = smooth.length;
    const base = h * 0.62;
    const raw = live && !mixedOn && hasRaw();

    for (let b = 0; b < n; b++) {
      const target = live ? bands[b] : 0.12 + 0.07 * Math.sin(idleT * 0.9 + b * 0.22) + 0.04 * Math.sin(idleT * 1.7 + b * 0.5);
      smooth[b] += (target - smooth[b]) * (live ? 0.35 : 0.08);
    }

    // filled spectrum curve
    const grad = hctx.createLinearGradient(0, base - h * 0.5, 0, base + h * 0.2);
    grad.addColorStop(0, raw ? "rgba(255,238,0,.38)" : "rgba(199,166,255,.32)");
    grad.addColorStop(1, "rgba(199,166,255,0)");
    hctx.beginPath();
    hctx.moveTo(0, base);
    for (let b = 0; b <= n; b++) {
      const x = (b / n) * w;
      const v = smooth[Math.min(n - 1, b)];
      hctx.lineTo(x, base - v * h * 0.48);
    }
    hctx.lineTo(w, base);
    hctx.closePath();
    hctx.fillStyle = grad;
    hctx.fill();

    // bars on top
    const bw = w / n;
    for (let b = 0; b < n; b++) {
      const v = smooth[b];
      const bh = v * h * 0.48;
      // colour-bar spectrum: lows → highs walk across the TV bars
      hctx.globalAlpha = 0.14 + v * (live ? 0.75 : 0.45);
      hctx.fillStyle = raw ? BARS[1] : BARS[Math.min(6, Math.floor((b / n) * 7))];
      hctx.fillRect(b * bw + bw * 0.2, base - bh, bw * 0.6, bh);
      hctx.globalAlpha = 1;
      // reflection
      hctx.fillStyle = `rgba(199,166,255,${0.05 + v * 0.08})`;
      hctx.fillRect(b * bw + bw * 0.2, base + 4, bw * 0.6, bh * 0.25);
    }
    // baseline
    hctx.fillStyle = "rgba(199,166,255,.25)";
    hctx.fillRect(0, base, w, 1);
  }

  function drawVU(live) {
    vctx.clearRect(0, 0, 36, 44);
    let level = 0;
    if (live && analyser) {
      analyser.getByteTimeDomainData(wave);
      let sum = 0;
      for (let i = 0; i < wave.length; i++) { const v = (wave[i] - 128) / 128; sum += v * v; }
      level = Math.min(1, Math.sqrt(sum / wave.length) * 3.2);
    }
    vuPeak = Math.max(level, vuPeak - 0.015);
    const segs = 11;
    for (let s = 0; s < segs; s++) {
      const on = s / segs < level;
      const col = s >= segs - 2 ? C.peak : C.signal;
      for (let c = 0; c < 2; c++) {
        vctx.fillStyle = on ? col : C.dim;
        vctx.fillRect(6 + c * 14, 40 - s * 3.6, 10, 2.4);
      }
    }
    const pk = Math.floor(vuPeak * segs);
    if (pk > 0) {
      vctx.fillStyle = pk >= segs - 2 ? C.peak : "#F1ECFA";
      for (let c = 0; c < 2; c++) vctx.fillRect(6 + c * 14, 40 - Math.min(segs - 1, pk) * 3.6, 10, 2.4);
    }
  }

  function liftLetters(bands, live) {
    if (reduceMotion.matches) return;
    const groups = [[0, 10], [10, 30], [30, 60], [60, 96]];
    letters.forEach((el, k) => {
      let v = 0;
      if (live) {
        const [a, z] = groups[k];
        for (let b = a; b < z; b++) v += bands[b];
        v /= z - a;
      }
      el.style.setProperty("--lift", `${(-v * 26).toFixed(1)}px`);
    });
    // portrait nods along with the low end
    if (portrait) {
      let bass = 0;
      if (live) { for (let b = 0; b < 12; b++) bass += bands[b]; bass /= 12; }
      portrait.style.setProperty("--bob", `${(-bass * 14).toFixed(1)}px`);
    }
  }
  const portrait = document.querySelector(".hero-portrait img");

  function frame() {
    const live = isPlaying() && !!analyser;
    const bands = live ? readBands(smooth.length) : null;
    idleT += 0.016;
    if (heroVisible) {
      drawHero(bands, live);
      liftLetters(bands, live);
    }
    drawVU(live);
    if (current >= 0) drawWave(current);

    const keepGoing = !reduceMotion.matches || isPlaying();
    if (keepGoing && !document.hidden) requestAnimationFrame(frame);
    else { loopRunning = false; drawVU(false); }
  }
  function startLoop() {
    if (loopRunning) return;
    loopRunning = true;
    requestAnimationFrame(frame);
  }

  new IntersectionObserver(([en]) => { heroVisible = en.isIntersecting; }).observe(heroCanvas);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) startLoop(); });

  let resizeT;
  window.addEventListener("resize", () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => { sizeHero(); drawAllWaves(); if (!loopRunning) drawHero(null, false); }, 120);
  });

  // =========================================================
  // Scroll: reveals, nav state, section highlight
  // =========================================================
  function setupReveals() {
    const els = document.querySelectorAll(".reveal");
    // stagger siblings
    const groups = new Map();
    els.forEach((el) => {
      const k = el.parentElement;
      const n = groups.get(k) || 0;
      el.style.setProperty("--d", `${n * 70}ms`);
      groups.set(k, n + 1);
    });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.2, rootMargin: "0px 0px -6% 0px" });
    els.forEach((el) => io.observe(el));
  }

  const nav = document.querySelector(".nav");
  window.addEventListener("scroll", () => nav.classList.toggle("scrolled", window.scrollY > 8), { passive: true });

  const links = [...document.querySelectorAll(".nav-links a")];
  const secIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      links.forEach((a) => {
        if (a.getAttribute("href") === `#${en.target.id}`) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  ["work", "process", "about"].forEach((id) => secIO.observe($(id)));

  // =========================================================
  // Copy Discord
  // =========================================================
  const copyBtn = $("copy-discord");
  copyBtn.addEventListener("click", async () => {
    const handle = copyBtn.dataset.handle;
    let ok = false;
    try {
      await navigator.clipboard.writeText(handle);
      ok = true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = handle;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (_) {}
      ta.remove();
    }
    const label = copyBtn.querySelector(".copy-label");
    label.textContent = ok ? "Copied!" : "Copy failed";
    copyBtn.classList.toggle("copied", ok);
    $("copy-status").textContent = ok ? `Copied ${handle} to clipboard` : "Copy failed";
    setTimeout(() => {
      label.textContent = "Copy handle";
      copyBtn.classList.remove("copied");
    }, 1800);
  });

  $("year").textContent = new Date().getFullYear();

  // =========================================================
  // Boot
  // =========================================================
  sizeHero();
  setupReveals();
  drawHero(null, false);
  startLoop();
  load();
})();
