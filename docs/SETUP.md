# Setup guide

This guide puts the alert on your own Google Sheet and Slack channel. It takes about 20 minutes. You need a Google account and permission to add an app to a Slack workspace.

Use a test Slack channel for the first run.

## 1. Make the sheet

1. Download [`sample-data/trailers.csv`](../sample-data/trailers.csv).
2. Open Google Sheets and start a blank spreadsheet.
3. Go to **File → Import → Upload** and choose the file. Pick **Replace current sheet** and leave **Convert text to numbers, dates, and formulas** ticked.
4. Rename the tab at the bottom to `Trailers`.

The script reads columns A to E, in this order, with the header in row 1:

| Column | Header | What goes in it |
|---|---|---|
| A | `id_ref` | Reference for the load |
| B | `unit_number` | Trailer number |
| C | `due_day` | Date the trailer must be unloaded by |
| D | `due_time` | Time it must be unloaded by |
| E | `hours_left` | Hours left before that deadline, as a number |

The sample trailers are made up. Their hours_left values are fixed numbers, so your first test always finds some rows. Step 7 makes them count down.

## 2. Copy the spreadsheet ID

The ID is the long part of the sheet's address between `/d/` and `/edit`:

```
https://docs.google.com/spreadsheets/d/THIS_PART_IS_THE_ID/edit
```

## 3. Make a Slack webhook

A webhook is a private address that lets the script post into one channel.

1. Go to [api.slack.com/apps](https://api.slack.com/apps) and choose **Create New App → From scratch**. Give it a name such as `SLA Alerts` and pick your workspace.
2. Open **Incoming Webhooks** and switch it on.
3. Choose **Add New Webhook**, pick the channel and allow it.
4. Copy the webhook URL. It starts with `https://hooks.slack.com/services/`.

Treat this URL like a password. Anyone who has it can post in your channel. Never paste it into the script file, a chat or a public repo. If it leaks, delete the webhook in the same Slack page and make a new one.

Some company workspaces need an admin to approve new apps.

## 4. Add the script

1. In your sheet, go to **Extensions → Apps Script**.
2. Delete the sample code in `Code.gs` and paste the whole of [`Slack_SLA_Alert.js`](../Slack_SLA_Alert.js).
3. At the top, fill in `CONFIG`:
   - `spreadsheetId`: the ID from step 2
   - `sheetName`: `'Trailers'`
4. Save with the disk icon.

## 5. Store the webhook in Script properties

1. In the Apps Script editor, open **Project Settings** (the gear icon on the left).
2. Under **Script Properties**, choose **Add script property**.
3. Property: `SLACK_WEBHOOK_URL`. Value: the webhook URL from step 3.
4. Choose **Save script properties**.

## 6. Test it

1. Back in the editor, pick `sendTestAlert` in the function list at the top and choose **Run**.
2. The first time, Google asks for permission. Choose **Review permissions** and your account. Google then shows "Google hasn't verified this app", because you wrote the app yourself. Choose **Advanced**, then **Go to (your project name)**, then **Allow**.
3. Your Slack channel should show **[TEST MODE] Scheduled Status Update** with every trailer in a table.
4. Now pick `sendHourlyAlertToSlack` and choose **Run**. With the sample sheet, it posts four trailers: the ones with 1.5, 2.25, 2.9 and 3.4 hours left.

If either run fails, see [Problems and fixes](#problems-and-fixes).

## 7. Make hours_left count down

With real trailers, column E should come from the deadline and the current time:

1. Put real dates in column C and times in column D.
2. In `E2`, type this formula and copy it down the column:

   ```
   =ROUND((C2+D2-NOW())*24, 2)
   ```

3. Go to **File → Settings**:
   - On **General**, check that the **Time zone** is the dock's time zone. `NOW()` and your dates use it.
   - On **Calculation**, set **Recalculation** to **On change and every minute**. Otherwise `NOW()` may not move while nobody has the sheet open, and the hourly check would read old numbers.

These menu names are from Google's help pages and have not been checked against the live Sheets screen while this guide was written. If they differ, look for the same settings nearby.

## 8. Turn on the hourly check

1. Pick `installHourlyTrigger` and choose **Run**, once.
2. Open **Triggers** (the alarm clock icon on the left). You should see one trigger for `sendHourlyAlertToSlack`, time-based, every hour.

From now on, the script runs about five minutes past every hour. It posts only when at least one trailer is in a window, so a quiet channel is normal.

To stop it, delete the trigger on the Triggers page.

## How the windows work

`CONFIG.matchHours` lists the whole-hour windows. The default `new Set([1, 2, 3])` means "post trailers with at least 1 and less than 4 hours left".

| hours_left | Window | Posted? |
|---|---|---|
| 3.4 | 3 | Yes |
| 2 | 2 | Yes |
| 1.5 | 1 | Yes |
| 4 | none | No, not yet |
| 0.6 | none | No, under 1 hour |
| -0.4 | none | No, already late |

Because the check runs every hour, each trailer is usually posted three times, at roughly 3, 2 and 1 hours left. To post earlier, add more windows, for example `new Set([1, 2, 3, 4])`.

Text in column E is read from its first number, so `2 hrs` reads as 2 and `1,5 h` as 1.5. Blank cells, dates and durations such as `2:30:00` are skipped. Plain numbers are best.

## Problems and fixes

| Message or symptom | What it means | Fix |
|---|---|---|
| `Script property SLACK_WEBHOOK_URL is not set` | The webhook was not saved | Step 5. The property name must match exactly |
| `Sheet "..." not found` | `sheetName` does not match the tab name | Make them identical, including capitals and spaces |
| `Unexpected error while getting the method or property openById` | The spreadsheet ID is wrong, or your account cannot open the sheet | Copy the ID again (step 2) |
| `Slack error 404: no_service` | The webhook was deleted or switched off | Make a new webhook (step 3) and save it again (step 5) |
| `Slack error 403` or `410` | The channel was archived, or an admin blocked the app | Pick another channel or ask your Slack admin |
| The test works but the hourly check never posts | No trailer is inside a window, or column E is not changing | Check the numbers in column E and the recalculation setting (step 7) |
| A trailer is posted twice in one hour, or one of its three posts is missing | Google runs hourly triggers "near" the chosen minute, up to about 15 minutes early or late | Known limit, see below |

When something fails, open **Executions** (the list icon on the left) to see the full error and the `Slack post ->` log lines.

## Known limits

- Trailers with 0 hours or less are not posted. The alert is a warning before the deadline, not a late list.
- Google can start an hourly trigger up to about 15 minutes early or late. Now and then a trailer can be posted twice within one window, or skip one of its three posts.
- The script reads columns A to E only, in the order above.
- Long alerts are split into several messages, one second apart, each a complete table.
