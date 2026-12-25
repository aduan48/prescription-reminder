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

- Alerts come every minute for 15 minutes, then every 5. After 4 hours the dose is marked missed.
- Add or edit medications and their times under "My medications". You cannot change one while it is due.
- Silent mode and Focus can mute the alerts.
- Cloudflare stores the medication list and dose history. Photos stay on the phone that took them,
  so deleting the Home Screen app deletes the photos.
- Changing the password signs every device out.

Test: `npm test`. Run locally: `npm run dev`, with `PASSWORD=...` in `.dev.vars`.
