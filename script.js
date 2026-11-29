(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const audio = $("audio");
  const body = document.body;

  let tracks = [];
  let current = -1;
  let filter = "All";

  const fmt = (s) => {
    if (!isFinite(s)) return "0:00";
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  };

  // ---------- Data ----------
  async function load() {
    try {
      const res = await fetch("data/tracks.json", { cache: "no-cache" });
      tracks = await res.json();
    } catch (e) {
      tracks = [];
    }
    const genres = [...new Set(tracks.map((t) => t.genre))];
    $("stat-tracks").textContent = tracks.length;
    $("stat-genres").textContent = genres.length;
    renderChips(genres);
    renderList();
    if (tracks.length) select(0, false);
  }

  // ---------- Genre chips ----------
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
        renderList();
      });
      wrap.appendChild(b);
    });
  }

  // ---------- Track list ----------
  function renderList() {
    const list = $("track-list");
    list.innerHTML = "";
    const visible = tracks
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => filter === "All" || t.genre === filter);

    if (!visible.length) {
      list.innerHTML = '<li class="empty">No tracks yet.</li>';
      return;
    }
    visible.forEach(({ t, i }) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "track" + (i === current ? " active" : "");
      b.dataset.index = i;
      b.setAttribute("aria-label", `Play ${t.title}, ${t.genre}`);
      if (i === current) b.setAttribute("aria-current", "true");

      const img = document.createElement("img");
      img.src = t.cover;
      img.alt = `Cover art for ${t.title}`;
      img.loading = "lazy";
      img.decoding = "async";
      img.width = 48;
      img.height = 48;

      const title = document.createElement("span");
      title.className = "track-title";
      title.textContent = t.title;

      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = t.genre;

      b.append(img, title, pill);
      b.addEventListener("click", () => {
        if (i === current) toggle();
        else select(i, true);
      });
      li.appendChild(b);
      list.appendChild(li);
    });
  }

  function markActive() {
    document.querySelectorAll(".track").forEach((el) => {
      const on = Number(el.dataset.index) === current;
      el.classList.toggle("active", on);
      on ? el.setAttribute("aria-current", "true") : el.removeAttribute("aria-current");
    });
  }

  // ---------- Player ----------
  function select(i, autoplay) {
    const t = tracks[i];
    if (!t) return;
    current = i;
    audio.src = t.file;
    $("np-title").textContent = $("pb-title").textContent = t.title;
    $("np-genre").textContent = $("pb-genre").textContent = t.genre;
    $("np-cover").src = $("pb-cover").src = t.cover;
    $("pb-cover").alt = `Cover art for ${t.title}`;
    updateProgress();
    markActive();
    if (autoplay) play();
  }

  function play() {
    if (current < 0 && tracks.length) select(0, false);
    audio.play().catch(() => {});
  }
  function toggle() {
    audio.paused ? play() : audio.pause();
  }
  function step(d) {
    if (!tracks.length) return;
    select((current + d + tracks.length) % tracks.length, true);
  }

  function setPlaying(on) {
    body.classList.toggle("is-playing", on);
    const label = on ? "Pause" : "Play";
    $("np-play").setAttribute("aria-label", label);
    $("pb-play").setAttribute("aria-label", label);
  }

  function updateProgress() {
    const d = audio.duration || 0;
    const p = d ? (audio.currentTime / d) * 100 : 0;
    const seek = $("np-seek");
    if (!seek.dataset.dragging) seek.value = Math.round(p * 10);
    seek.style.setProperty("--p", p + "%");
    $("pb-fill").style.width = p + "%";
    $("np-cur").textContent = fmt(audio.currentTime);
    $("np-dur").textContent = fmt(d);
  }

  $("np-play").addEventListener("click", toggle);
  $("pb-play").addEventListener("click", toggle);
  $("np-prev").addEventListener("click", () => step(-1));
  $("np-next").addEventListener("click", () => step(1));

  const seek = $("np-seek");
  seek.addEventListener("input", () => {
    seek.dataset.dragging = "1";
    if (audio.duration) audio.currentTime = (seek.value / 1000) * audio.duration;
  });
  seek.addEventListener("change", () => delete seek.dataset.dragging);

  audio.addEventListener("play", () => setPlaying(true));
  audio.addEventListener("pause", () => setPlaying(false));
  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("loadedmetadata", updateProgress);
  audio.addEventListener("ended", () => step(1));

  // ---------- Copy Discord ----------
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
    copyBtn.textContent = ok ? "Copied!" : "Copy failed";
    copyBtn.classList.toggle("copied", ok);
    $("copy-status").textContent = ok ? `Copied ${handle} to clipboard` : "Copy failed";
    setTimeout(() => {
      copyBtn.textContent = "Copy";
      copyBtn.classList.remove("copied");
    }, 1800);
  });

  load();
})();
