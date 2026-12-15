# Deployment Guide (Stock Management & POS)

## 1. Database Migrations (Supabase SQL Editor)
Ensure all migrations in `supabase/migrations/` have been run in order:
- `20261118000001_core.sql` through `20261118000008_grants_fix.sql`
- `20261118000009_cashbook.sql`
- `20261118000010_pos_wholesale.sql`
- `20261118000011_shifts_returns_auto_income.sql`
- `20261118000012_product_import.sql`
- `20261118000013_manage_codes.sql`

## 2. Environment Variables
Set these on your hosting provider (Vercel, Netlify, or Cloudflare Pages):
- `VITE_SUPABASE_URL` — your Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — your Supabase anon/public key

## 3. Deploy Frontend (`dist/`)
- **Build command:** `npm run build`
- **Output directory:** `dist`
- SPA routing fallback is already configured for Vercel (`vercel.json`) and Netlify / Cloudflare Pages (`public/_redirects`).

## 4. Supabase Edge Function (Admin Add User)
Deploy the `admin-create-user` Edge Function so Administrators can create new accounts directly from **Users & Roles**:
```bash
supabase functions deploy admin-create-user
```

## 5. Supabase Auth Redirect URLs
In **Supabase Dashboard → Authentication → URL Configuration**:
- Set **Site URL** to your live domain (e.g. `https://your-app.vercel.app`)
- Add your live domain to **Redirect URLs**

## 5. Install as an App (PWA)
- **Android / Desktop Chrome or Edge:** Open the live HTTPS site and click **Install app** in the address bar or browser menu.
- **iPhone / iPad Safari:** Tap **Share → Add to Home Screen**.
