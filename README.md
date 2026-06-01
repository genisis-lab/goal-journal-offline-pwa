# Goal Journal

A cloud-primary goal journal and task planner. Tasks disappear from the active list when marked done, but completion snapshots remain in History. If Wi-Fi drops, the device keeps a local backup and syncs again when the user reconnects.

## Stack

- React + Vite + TypeScript
- IndexedDB via Dexie for temporary device backup
- Supabase Auth + Postgres for Google sign-in and sync
- Browser notifications for reminders
- Cloudflare Pages deployment through Wrangler

## Local Setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

The app works in guest mode without environment variables. Add Supabase values to enable Google sign-in and cross-device cloud sync.

## Supabase + Google Sign-In

1. Create a Supabase project.
2. Run the SQL in `supabase/schema.sql` in the Supabase SQL editor.
3. In Google Auth Platform, create a Web application OAuth client.
4. Add your Cloudflare Pages production origin as an authorized JavaScript origin:
   - `https://goal-journal-offline-pwa.pages.dev`
5. Add the Supabase callback URL as an authorized redirect URI:
   - `https://<project-ref>.supabase.co/auth/v1/callback`
6. In Supabase Authentication > Providers > Google, enable Google and paste the Google Client ID and Client Secret.
7. In Supabase Authentication > URL Configuration, set:
   - Site URL: your production Cloudflare URL
   - Additional redirect URLs: your Cloudflare Pages URL and any preview URLs you use
8. Put these values in `.env.local`:

```bash
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
VITE_SITE_URL=https://goal-journal-offline-pwa.pages.dev
```

## Cloudflare Deploy

```bash
npm run build
npx wrangler pages deploy dist --project-name goal-journal-offline-pwa --branch main
```

Cloudflare Pages serves the `dist` build output. Keep the build command as `npm run build`.

## Background Push Reminders

Closed-app iPhone PWA reminders need Web Push. The app stores each signed-in device subscription in Supabase, then a separate Cloudflare Worker checks due reminders every minute and sends a generic push notification.

1. Generate VAPID keys:

```bash
npm run push:keys
```

2. Put `VITE_VAPID_PUBLIC_KEY` in `.env.local` and redeploy the Pages app.
3. Put `VAPID_PUBLIC_KEY` in `wrangler.push.jsonc`.
4. Store the private values as Worker secrets:

```bash
npx wrangler secret put VAPID_PRIVATE_KEY --config wrangler.push.jsonc
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config wrangler.push.jsonc
```

5. Deploy the scheduled Worker:

```bash
npm run push:deploy
```

Never expose `VAPID_PRIVATE_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in client code.

## Verification

```bash
npm test
npm run build
```
