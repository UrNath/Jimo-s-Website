# JIMO — portfolio

One-page site for JIMO, mixing engineer. Plain HTML/CSS/JS, no build step.

## Edit content
- **Tracks:** `data/tracks.json`: `title`, `genre` (the category chip: `Title`, `Stage`, `Boss`, or any new one), `note` (small subtitle, optional), `file`. Track and category counts update automatically.
- **Covers:** leave `cover` out and the site draws a TV test-card cover for the track (bar order and circle seeded from the title, scope line from the track's own waveform). Add `"cover": "images/whatever.png"` to use real artwork instead.
- **Portrait / signature:** `images/jimo-portrait.webp` (hero), `images/jimo-avatar.webp` (nav, About), `images/signature.png`, `images/favicon.png`, all cut from Jimowtous' illustration.
- **Before/after (optional):** add `"raw": "audio/my-mix-raw.mp3"` to a track (the unmixed bounce, same length and start point as the mix). The track gets an A/B badge and the player shows a Mixed/Before switch (keyboard: `B`). Tracks without `raw` hide the switch.
- **Process steps:** search `TODO(Jimo)` in `index.html` to confirm the four steps.
- **Audio:** put MP3s (320 kbps) in `audio/`. The current five are Jimo's rhythm-game tracks, encoded from the WAVs in his Drive folder.
- **Waveforms:** `data/peaks.json` holds each track's waveform and length, so visitors only download an MP3 when they press play. After adding a track, run `python tools/make-peaks.py path/to/mix.wav audio/my-mix.mp3` (16-bit WAV, no extra packages). If you skip it the track still works; its waveform just appears once it starts playing.
- **Bio:** search `TODO(Jimo)` in `index.html`.

Encode a track: `ffmpeg -i mix.wav -c:a libmp3lame -b:a 320k audio/my-mix.mp3`

## Deploy
Hosted on GitHub Pages from the `main` branch (root folder): https://urnath.github.io/Jimo-s-Website/
Every push to `main` republishes the site within a minute or two. When you change `styles.css` or `script.js`, bump the `?v=` number on their links in `index.html` so visitors don't get an old cached copy.
