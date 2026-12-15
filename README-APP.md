# App code (steps 3 to 6A-2) - how to install

1. Unzip INTO your stock-system-v2 folder. Choose "Replace" when asked.
   (It replaces App.tsx, nav.ts, AppShell.tsx, the two language files and the lib files.)
2. Run migration supabase/migrations/20261118000008_grants_fix.sql in the Supabase SQL Editor
   (safe even though you already ran the fix by hand).
3. In the terminal:  npm run build   then   npm run lint   then   npm run dev
4. Open http://localhost:5173 and sign in with the admin user you created.

If npm run build shows errors, send the full text to Claude.
