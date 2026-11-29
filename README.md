# JIMO — portfolio

One-page site for JIMO, mixing engineer. Plain HTML/CSS/JS, no build step.

## Edit content
- **Tracks:** `data/tracks.json` (`title`, `genre`, `file`, `cover`). Track and genre counts update automatically.
- **Audio:** put MP3s (320 kbps) in `audio/`. The current files are synthesized placeholders.
- **Covers / logo:** `images/`. Replace `logo-placeholder.svg` and the `cover-*.svg` files.
- **Bio:** search `TODO(Jimo)` in `index.html`.

Encode a track: `ffmpeg -i mix.wav -c:a libmp3lame -b:a 320k audio/my-mix.mp3`

## Deploy
Pushes to `main` deploy to Vercel Production. Preview deployments are off.
`.github/workflows/vercel-cleanup.yml` deletes all older deployments after each successful
production deploy; it needs the `VERCEL_TOKEN` repo secret plus `VERCEL_PROJECT_ID` and
`VERCEL_TEAM_ID` repo variables.
