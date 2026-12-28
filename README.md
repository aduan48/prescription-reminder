# Medication reminders

A private web app for one person. It sends notifications until you take one photo covering everything due.
Runs on Cloudflare's free plan.

## Set up

1. `npm install`
2. `npx wrangler login`
3. `npx wrangler d1 create prescription-reminder`, then add the `database_id` it prints to `wrangler.jsonc`
4. `npx wrangler secret put PASSWORD` (at least 8 characters, longer is better)
5. `npm run deploy`
6. On the iPhone (iOS 16.4 or later), open the link in Safari, then Share > Add to Home Screen.
   Open it from that icon, sign in, and tap "Turn on notifications".

## Good to know

- Alerts come every 15 seconds for 10 minutes, then every minute, until the photo. After 4 hours the dose is marked missed.
- With several drops due, tap each one as you use it. Drops for the same eye unlock after 2 minutes, with a chime and alerts.
- `public/alarm.m4a` is the same chime, for use as a Clock alarm sound.
- Add or edit medications and their times under "My medications". You cannot edit one while it is due, but you can delete it, which stops its alerts.
- Silent mode and Focus can mute the alerts.
- Cloudflare stores the medication list and dose history. Photos are never saved or uploaded.
- Changing the password signs every device out.

Test: `npm test`. Run locally: `npm run dev`, with `PASSWORD=...` in `.dev.vars`.

## Automatic deploys

GitHub Actions tests every push and pull request, and deploys `main` when the tests pass. To turn deploys on:

1. In Cloudflare, create an API token from the "Edit Cloudflare Workers" template and add the permission Account > D1 > Edit.
2. `gh secret set CLOUDFLARE_API_TOKEN` and paste the token.
3. `gh variable set CLOUDFLARE_ACCOUNT_ID` and paste the account ID.
