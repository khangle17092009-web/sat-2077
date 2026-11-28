# SAT://2077 — Cloud Uplink Setup (Supabase)

SAT://2077 runs 100% locally out of the box (using `localStorage` + `IndexedDB`). When you want seamless cloud sync across PC, Laptop, and iPad:

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard and execute [`supabase/schema.sql`](./supabase/schema.sql).
3. Copy your **Project URL** and **anon public key** from **Project Settings → API**.
4. Create a `.env` file in the project root (copy `.env.example`) and paste your keys:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
   ```
5. Restart the dev server (`npm run dev`), open **DATA VAULT → UPLINK // CLOUD SYNC**, and sign in!

> Note: Files larger than 50 MB (such as *Erica Meltzer SAT Reading 5th Edition*) are already pre-linked via Google Drive preview in `DATA VAULT` so they work on every device without hitting Supabase Storage size limits.
