# Pump Pilot — Static HTML/CSS/JS + Supabase

This is a light, single‑page version of your PRD implemented with **vanilla HTML/CSS/JS**. It talks to Supabase directly via the browser SDK—no Node/Next.js required.

## What’s included
- Auth (email/password)
- Training: sessions, sets, per‑exercise log, session feedback
- Nutrition: macro profiles, weekly allocation, meal logging
- Recovery: daily check‑in (stored in `feedback` with nullable `session_id`)
- Progress: bodyweights + chart, photo upload/list from a public `photos` bucket
- Settings: weak‑point selection, exercise library CRUD
- Fail‑fast env guard if Supabase URL/Key not set
- Minimal charts with Chart.js

## Quick start
1. Create a new Supabase project.
2. In **Storage**, create a public bucket named `photos`.
3. In **SQL Editor**, run **schema.sql** from this repo to create tables + RLS policies.
4. Open `index.html` locally (double‑click) or host the folder on Vercel/Netlify/etc.
5. In the app, go to **Settings → Environment**, paste:
   - `NEXT_PUBLIC_SUPABASE_URL` (your project URL)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (anon key)
   These are stored in `localStorage` for this static app.

> If you prefer hard‑coding, set the values inside `supabase.js` where `saved` is read, or pre‑seed `localStorage` in your own wrapper.

## Notes
- This is intentionally simple and unopinionated. You can theme via `styles.css`.
- The **macro intelligence** and **auto progression** bits are placeholders for future logic.
- For private deployments, consider proxying requests through a server to hide additional logic/keys.

## Deploy
- Drag‑and‑drop this folder into Vercel as a static site or push to a repo and select **Framework preset: Other**.
- Ensure the site can load from your Supabase project’s URL (CORS allowed by default).

© 2025 Pump Pilot
