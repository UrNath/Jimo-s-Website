# JIMO — portfolio

One-page site for JIMO, mixing engineer. Plain HTML/CSS/JS, no build step.

## Edit content
- **Tracks:** `data/tracks.json`: `title`, `genre` (the category chip: `Title`, `Stage`, `Boss`, or any new one), `note` (small subtitle, optional), `file`. Track and category counts update automatically.
- **Covers:** leave `cover` out and the site draws a TV test-card cover for the track (bar order and circle seeded from the title, scope line from the track's own waveform). Add `"cover": "images/whatever.png"` to use real artwork instead.
- **Portrait / signature:** `images/jimo-portrait.webp` (hero), `images/jimo-avatar.webp` (nav, About), `images/signature.png`, `images/favicon.png`, all cut from Jimowtous' illustration.
- **Before/after (optional):** add `"raw": "audio/my-mix-raw.mp3"` to a track (the unmixed bounce, same length and start point as the mix). The track gets an A/B badge and the player shows a Mixed/Before switch (keyboard: `B`). Tracks without `raw` hide the switch.
- **Process steps:** search `TODO(Jimo)` in `index.html` to confirm the four steps.
- **Audio:** put MP3s (320 kbps) in `audio/`. The current five are Jimo's rhythm-game tracks, encoded from the WAVs in his Drive folder.
- **Bio:** search `TODO(Jimo)` in `index.html`.

Encode a track: `ffmpeg -i mix.wav -c:a libmp3lame -b:a 320k audio/my-mix.mp3`

## Deploy
Pushes to `main` deploy to Vercel Production. Preview deployments are off.
`.github/workflows/vercel-cleanup.yml` deletes all older deployments after each successful
production deploy; it needs the `VERCEL_TOKEN` repo secret plus `VERCEL_PROJECT_ID` and
`VERCEL_TEAM_ID` repo variables.
