# Medication reminders

Your Mac runs the app; your phone gets the alerts. Needs only Python 3.

1. On the Mac: `caffeinate -is python3 app.py`. Allow incoming connections if macOS asks.
2. On the phone: install the free **ntfy** app and subscribe to the topic printed in the terminal.
3. Tap the "Medication reminders are on" notification to open the app (phone and Mac on the same Wi-Fi).

At each dose time you are alerted every minute for 15 minutes, then every 5, until you take a photo.
After 4 hours the dose is marked missed. For several doses a day, add the medication once per time.

- The Mac must stay awake with the lid open, or no reminders are sent.
- Alerts pass through the public ntfy.sh. They contain the app's local link, never medication names.
- Medications and photos stay in `meds.db` on the Mac. Back up that file to keep your history.

Test: `python3 test_app.py`
