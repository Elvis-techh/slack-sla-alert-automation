# Automated SLA Tracking & Slack Alert Integration

**Role:** Automation Specialist & Operations Lead  
**Timeline:** Peak Season 2025  
*(Note: Code has been sanitized. Webhook URLs and spreadsheet IDs are redacted).*

**[Try the interactive demo](https://elvis-techh.github.io/slack-sla-alert-automation/demo/)**: it runs this repository's real script in your browser, with Google Sheets and Slack simulated and made-up trailers.

---

## 🚨 The Problem (The Visibility Blindspot)
During the company's highest-volume Peak season, the inbound transportation team lost visibility on critical Service Level Agreements (SLAs). Specifically, the "Must Unload By" (MUB) performance metric crashed to a dangerous **30%**. 

Supervisors and administrators were relying on manual spreadsheet checks to see which trailers were at risk of breaching their SLA. By the time a manager realized a trailer was running late, the SLA was already missed.

## 💡 The Solution (Real-Time Push Notifications)
I engineered an automated alert system that completely removed the need for managers to check spreadsheets, instead pushing critical data directly to them.

* **Automated Polling:** Wrote a Google AppScript that runs on a 1-hour time-based trigger, querying a live Google Sheet database for trailers that are 1 to 3 hours away from missing their SLA (from 1 up to 4 hours left).
* **Slack API Integration:** Integrated an incoming Slack Webhook to instantly parse the at-risk data, format it into a clean monospace table, and push the notification directly to the management Slack channel. 

## 🛠 The Tech Stack
* **Languages:** Google AppScript (JavaScript)
* **APIs:** Slack API (Incoming Webhooks)
* **Platforms:** Google Workspace, Slack Enterprise
* **Quality:** Node.js tests that run the real script against stand-ins for Sheets and Slack; a dependency-free browser demo built on the same stand-ins

## 📈 The Business Impact (The ROI)
* **Massive Metric Recovery:** By providing immediate, automated visibility to the floor, we recovered the MUB SLA performance from **30% to a sustained 100%** through the remainder of Peak season.
* **Proactive Management:** Supervisors transitioned from reactively putting out fires to proactively assigning labor to at-risk trailers *before* they breached.
* **Cross-Functional Alignment:** The automated alerts created a single source of truth for supervisors, admins, and operational managers, drastically improving communication across shifts.

---

## How it works

1. **The sheet.** Each row is an inbound trailer: `id_ref`, `unit_number`, `due_day`, `due_time` and `hours_left` (columns A to E).
2. **The hourly check.** A time-based trigger runs `sendHourlyAlertToSlack` about five minutes past every hour. A trailer is picked when its hours left fall in one of the windows in `CONFIG.matchHours`. Window 3 means from 3 up to 4 hours, so 3.4 counts.
3. **The Slack post.** Picked trailers go to the channel as one monospace table. Each trailer is usually posted three times, at roughly 3, 2 and 1 hours left. Long lists are split into several complete tables.

The webhook URL is kept in the project's Script properties, never in the code.

## Set it up

Follow [docs/SETUP.md](docs/SETUP.md). It takes about 20 minutes and starts from the made-up [sample sheet](sample-data/trailers.csv).

## What is in this repository

| Path | What it is |
|---|---|
| [`Slack_SLA_Alert.js`](Slack_SLA_Alert.js) | The Apps Script. Paste it into the Apps Script editor |
| [`docs/SETUP.md`](docs/SETUP.md) | Step-by-step setup, how the windows work, problems and fixes |
| [`sample-data/trailers.csv`](sample-data/trailers.csv) | Made-up trailers to import as your first sheet |
| [`demo/`](demo/) | The browser demo. It loads the script above unchanged |
| [`tests/`](tests/) | Tests. Run `npm test` (Node 18 or later, nothing to install) |

## Known limits

- Trailers with 0 hours or less are not posted. The alert warns before a deadline; it is not a late list.
- Google starts hourly triggers up to about 15 minutes early or late, so now and then a trailer can be posted twice in one window or skip one of its three posts.
- The script reads columns A to E only, in the order above.

## Changes

**December 2026 cleanup**
- Hour matching uses whole-hour windows. The first version needed exactly 1, 2 or 3, so values like 1.5 or 2.93 were never posted.
- Blank `hours_left` cells are skipped instead of being read as 0; `1,5` reads as 1.5.
- Long alerts are split by rows, so every Slack message is a complete table.
- The `testMode` switch became a separate `sendTestAlert()` function, so the hourly trigger can never be left in test mode.
- Removed the "Hello, World!" test helper and the helper that asked for the webhook URL to be pasted into the code.
- One retry when Slack is busy or failing; a one-second pause between parts.
- Added tests, the setup guide, the sample sheet and the browser demo.
