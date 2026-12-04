# Deploying MahjongNOW to Vercel (3 Simple Steps)

Everything in this repo is already pre-configured with `vercel.json` and `render.yaml`.
You only need **free accounts** on GitHub, Render (for the live multiplayer WebSocket game server), and Vercel (for your `*.vercel.app` website & custom domain).

---

## Step 1 — Put This Folder on GitHub
1. Create a free repo at **https://github.com/new** named `mahjongnow` (leave all checkboxes unchecked).
2. In your project folder (`C:\Users\speed\.t3\projects\mahjong`), run:
   ```powershell
   git remote add origin https://github.com/<YOUR-GITHUB-USERNAME>/mahjongnow.git
   git branch -M main
   git push -u origin main
   ```

---

## Step 2 — Launch the Live Game Server on Render (Free, 1-Click)
1. Go to **https://dashboard.render.com/blueprints** and sign in with GitHub.
2. Click **New Blueprint Instance** → pick your `mahjongnow` repo → click **Apply**.
   - Render reads `render.yaml` automatically — you don't need to type any commands.
3. Wait ~2 minutes until it says **Live**, then copy its URL at the top (it looks like `https://mahjongnow-server.onrender.com`).

*(Note: Render's free tier sleeps after 15 minutes of inactivity and wakes up automatically in ~20–40 seconds on the first visit.)*

---

## Step 3 — Launch Your Website on Vercel (`*.vercel.app`)
1. Go to **https://vercel.com/new** and sign in with GitHub.
2. Click **Import** next to your `mahjongnow` repo.
   - Vercel reads `vercel.json` automatically — do **not** change the build/output commands.
3. Expand **Environment Variables** and add **one** variable:
   - **Key**: `VITE_API_URL`
   - **Value**: `https://mahjongnow-server.onrender.com` *(paste the exact Render URL from Step 2, no trailing slash)*
4. Click **Deploy**!

In ~60 seconds, Vercel gives you your live public URL like **`https://mahjongnow.vercel.app`**.

### Optional: Rename Your `.vercel.app` URL or Add a Custom Domain
- In Vercel → open your project → **Settings → Domains**:
  - Edit the free `.vercel.app` domain, **or**
  - Click **Add** to attach your own domain (e.g. `mahjongnow.com`) — Vercel will give you DNS records to paste into your domain registrar and sets up HTTPS automatically.
  - If you use a custom domain (not `*.vercel.app`), also add `CORS_ORIGIN=https://yourdomain.com` in Render → **Environment** so your custom domain can connect to the game server.
