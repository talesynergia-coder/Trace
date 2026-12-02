# TRACE — Your life. Searchable.

> If you found it, saw it, heard it or thought it, you should be able to find it again.

TRACE is a personal "second brain" web app. Capture notes, ideas, links, photos/screenshots, voice memos and files — then search them in plain language, see how they connect, and get them resurfaced. Sign in on any device and everything is **there, synced, in real time**.

It's a static site (no build step) that runs on **GitHub Pages**, with **Supabase** providing sign-in, the database, private file storage and live sync. Both are free to start.

## What's inside

| Screen | What it does |
| --- | --- |
| **Home** | Big search bar, collections, recently captured, a daily resurfaced memory, an insight card, and a floating capture button |
| **Search** | Natural language: *"photos from last week"*, *"voice memos"*, *"what did I save about calculus?"*. Typo-tolerant, highlights matches, answers questions from your own notes |
| **Memories** | Grid/list of everything; filter by type, collection, tag; sort; pin |
| **Timeline** | Day-by-day history |
| **Connections** | An auto-built map linking memories that share topics or tags |
| **Insights** | Streaks, weekly activity, type breakdown, top topics |
| **Capture** | Note · Idea · Link · Photo (camera / upload / paste screenshot, optional OCR) · Voice (recording + live transcript where the browser supports it) · File |

**Two layers of smarts:**
- **Always on, on your device:** tagging, related memories, search ranking, insights and quick summaries use classic text algorithms. No API keys, nothing leaves your device.
- **Optional real AI (free):** **Ask AI** on the Search screen answers questions from your memories with numbered citations, and **AI summary & tags** in any memory writes a summary and suggests tags. It uses Google's free Gemini tier through a Supabase Edge Function, so your key stays secret — set it up in step 6. Skip step 6 and everything else still works.

## Accounts and sync

- Sign in with **email + password**, **magic link**, or **Google** (optional).
- Each account's data is private, enforced by database Row Level Security — one user can never read another's rows or files.
- Sign in with the **same account** on any phone, tablet or computer and the same memories appear. Changes show up on other open devices within a second (Supabase Realtime).
- Works **offline**: changes are saved on the device and pushed automatically when you're back online.
- **Different accounts** on the same device stay separate; signing out of one and into another shows only that account's data.

## Setup (about 10 minutes)

### 1. Create the Supabase project
1. Go to [supabase.com](https://supabase.com) → **New project** (free tier is fine).
2. Open **SQL Editor → New query**, paste the contents of [`schema.sql`](schema.sql), and click **Run**. This creates the tables, security rules, the private file bucket and enables realtime.
3. Open **Project Settings → API** and copy the **Project URL** and the **anon public** key.

### 2. Add your keys
Edit [`config.js`](config.js):

```js
export const CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "eyJ...your anon key...",
};
```

The anon key is meant to be public — your data is protected by the security rules in `schema.sql`. **Never** put the `service_role` key here.

### 3. Publish on GitHub Pages
1. Create a new GitHub repository and upload all these files to its root (or `git push` them).
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** → Save.
3. After a minute your app is live at `https://<your-username>.github.io/<repo-name>/`.

### 4. Tell Supabase your site URL (needed for email links and Google)
In Supabase: **Authentication → URL Configuration**
- **Site URL:** `https://<your-username>.github.io/<repo-name>/`
- **Redirect URLs:** add the same URL (and `http://localhost:8000/` if you test locally).

### 5. Optional: Google sign-in
Supabase **Authentication → Providers → Google**: create OAuth credentials in Google Cloud Console, and set the authorized redirect URI to the callback URL Supabase shows you. Skip this and the email options still work.

### 6. Optional: turn on real AI (free)

The AI calls go through a small Supabase Edge Function (`supabase/functions/ask`) so your AI key is never in the browser. It uses **Google Gemini's free tier by default — no billing needed**. Each signed-in user is limited to 60 AI calls per 24 hours (change with `AI_DAILY_LIMIT`), which also keeps you inside the free quota.

1. Get a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Don't add billing — without it you can't be charged.
2. Make sure you ran the latest `schema.sql` (it includes the `ai_usage` table the limit uses; safe to re-run).
3. Deploy the function — pick one:

   **Dashboard (no tools needed):** Supabase → **Edge Functions → Deploy a new function → Via Editor**, name it exactly `ask`, paste the contents of [`supabase/functions/ask/index.ts`](supabase/functions/ask/index.ts), and **Deploy**. Then **Edge Functions → Secrets** → add `GEMINI_API_KEY`.

   **CLI:**
   ```bash
   npm i -g supabase            # or: brew install supabase/tap/supabase
   supabase login
   supabase link --project-ref YOUR-PROJECT-REF
   supabase secrets set GEMINI_API_KEY=your-key
   supabase functions deploy ask
   ```
4. Open TRACE, search for something, and tap **Ask AI about this**.

**Things to know about the free tier**
- **Privacy:** Google's docs indicate that content sent on the free tier may be used to improve their products (paid-tier data isn't). Only your question plus the few memories relevant to it, or the one memory you ask to summarise, is ever sent — never photos or files — but don't use AI on anything you'd want kept private. Everything else in TRACE never leaves your Supabase project.
- **Limits change:** Google sets the free quota and can change it. See your current limits in [AI Studio](https://aistudio.google.com/rate-limit). If you hit them, the app shows "free AI quota is used up" and works normally otherwise.
- **Model:** the default is `gemini-flash-latest`. If you see "model wasn't found", set the `AI_MODEL` secret to a Gemini model your key can use (listed in AI Studio).
- **Prefer Claude (paid)?** Set secrets `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`. Not needed for the free setup.

### Optional: skip email confirmation while testing
Supabase **Authentication → Providers → Email** → turn off *Confirm email* to sign in instantly after sign-up.

## What it costs: nothing

| Piece | Plan | Limits worth knowing |
| --- | --- | --- |
| Hosting | GitHub Pages (free; as far as I know, free accounts need a *public* repo) | Your notes are **not** in the repo — only the app code is |
| Sign-in, database, files, sync | Supabase **Free** plan | 500 MB database, 1 GB file storage, 50 MB per file, 50,000 monthly users |
| AI (optional) | Gemini free tier | Quota set by Google; no billing account attached |

**Important:** Supabase pauses free projects after about **7 days of low activity**. Opening TRACE (or the Supabase dashboard) at least weekly keeps it awake. If it does pause, nothing is lost: Supabase dashboard → your project → **Resume project** (restorable for up to a year).

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

With `config.js` left empty the app runs in **local-only mode** (no sign-in, data stays in your browser) — handy for trying it out.

## Install on your phone / iPad
- **iPhone / iPad:** Safari → Share → **Add to Home Screen**
- **Android / Chrome:** menu → **Install app**

Tip: copy a screenshot or link and paste it anywhere in TRACE — it opens the capture sheet pre-filled.

## Files

```
index.html      app shell
styles.css      look & feel
app.js          UI, screens, capture, auth screens
data.js         Supabase auth + sync + offline queue (and local mode)
nlp.js          on-device search, tagging, summaries, related memories
config.js       ← your Supabase keys go here
schema.sql      ← run once in Supabase
supabase/       Edge Function that holds your AI key (optional free AI, step 6)
sw.js, manifest.webmanifest, icons   PWA / offline support
```

## Notes & limits
- Uploads are capped at 25 MB per file (change `file_size_limit` in `schema.sql`).
- Voice transcripts use the browser's speech recognition where available (Chrome/Edge/Safari); recordings work everywhere.
- "Read text in image" (OCR) loads a small model from a CDN the first time you use it.
- Two devices editing the *same* memory at the same moment: the most recent edit wins.
