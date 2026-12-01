/**
 * Slack SLA Alert (Google Apps Script)
 *
 * Every hour, reads a sheet of inbound trailers and posts the ones that are
 * close to their "Must Unload By" deadline to a Slack channel, as a table.
 *
 * Setup steps: docs/SETUP.md. The Slack webhook URL is kept in the script
 * property SLACK_WEBHOOK_URL (Project Settings > Script properties). It is
 * never written in this file.
 *
 * Functions to run by hand from the Apps Script editor:
 *   sendTestAlert()          posts every row once, marked [TEST MODE]
 *   installHourlyTrigger()   runs sendHourlyAlertToSlack every hour
 */

/***** CONFIG *****/
const CONFIG = {
  spreadsheetId: 'YOUR_SPREADSHEET_ID',
  sheetName: 'YOUR_SHEET_NAME',
  subject: 'Scheduled Status Update',
  // Whole-hour windows to alert on. 3 means "at least 3 and under 4 hours left".
  // With the hourly trigger, each trailer is alerted about three times:
  // with roughly 3, 2 and 1 hours left.
  matchHours: new Set([1, 2, 3]),
  // Longer alerts are split into several messages of at most this length.
  maxMessageChars: 3500,
};

const WEBHOOK_PROP_KEY = 'SLACK_WEBHOOK_URL';

// Columns A to E of the sheet, in this order. Row 1 is the header row.
const HEADERS = ['id_ref', 'unit_number', 'due_day', 'due_time', 'hours_left'];
const HOURS_COL = 4; // position of hours_left in HEADERS, counting from 0

/***** ENTRY POINTS *****/

/** Run by the hourly trigger. Posts only the trailers inside the windows. */
function sendHourlyAlertToSlack() {
  runAlert_({ testMode: false });
}

/** Run by hand to check the setup. Posts every row, marked [TEST MODE]. */
function sendTestAlert() {
  runAlert_({ testMode: true });
}

/** Run by hand once. Safe to run again: it replaces the old trigger. */
function installHourlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'sendHourlyAlertToSlack') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendHourlyAlertToSlack').timeBased().everyHours(1).nearMinute(5).create();
}

/***** MAIN FLOW *****/

function runAlert_(opts) {
  const testMode = Boolean(opts && opts.testMode);
  const ss = SpreadsheetApp.openById(CONFIG.spreadsheetId);
  const sh = ss.getSheetByName(CONFIG.sheetName);
  if (!sh) throw new Error(`Sheet "${CONFIG.sheetName}" not found`);
  SpreadsheetApp.flush();

  const numRows = Math.max(sh.getLastRow() - 1, 0);
  let display = [];
  let raw = [];
  if (numRows > 0) {
    const range = sh.getRange(2, 1, numRows, HEADERS.length);
    display = range.getDisplayValues().map(r => r.map(clean_));
    raw = range.getValues();
  }

  const rows = pickRows_(raw, display, testMode);
  const messages = buildMessages_(rows, testMode);
  messages.forEach((text, i) => {
    if (i > 0) Utilities.sleep(1000); // Slack webhooks take about one message per second
    postToSlack_(text);
  });
}

/** Rows to send, as display text. Blank rows are always skipped. */
function pickRows_(raw, display, testMode) {
  const out = [];
  for (let i = 0; i < display.length; i++) {
    const cells = display[i].slice(0, HEADERS.length);
    if (cells.every(c => c === '')) continue;
    if (testMode) {
      out.push(cells);
      continue;
    }
    const hoursLeft = parseHoursLeft_(raw[i][HOURS_COL], cells[HOURS_COL]);
    if (alertWindow_(hoursLeft) !== null) out.push(cells);
  }
  return out;
}

/**
 * The whole-hour window a trailer falls in, or null if it is not alerted.
 * 1.5 hours left is window 1, 3.99 is window 3, 4 is outside [1, 2, 3].
 */
function alertWindow_(hoursLeft, matchHours) {
  const windows = matchHours || CONFIG.matchHours;
  if (!Number.isFinite(hoursLeft)) return null;
  // The tiny nudge keeps 2.9999999999 (a rounding error for 3) in window 3.
  const hour = Math.floor(hoursLeft + 1e-9);
  return windows.has(hour) ? hour : null;
}

/**
 * Reads hours_left from a cell. Numbers are used as they are. Text such as
 * "2 hrs" or "1,5 h" is read from the first number in it. Blank cells, dates,
 * durations and text without a number give NaN, so the row is skipped.
 */
function parseHoursLeft_(rawVal, displayVal) {
  if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : NaN;
  if (Object.prototype.toString.call(rawVal) === '[object Date]') return NaN;
  const text = String(displayVal ?? '').trim() || String(rawVal ?? '').trim();
  const found = text.match(/-?\d+(?:[.,]\d+)?/);
  return found ? Number(found[0].replace(',', '.')) : NaN;
}

/***** FORMATTING *****/

/** Cell text safe for a Slack code block: no control characters or backticks. */
function clean_(v) {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/`/g, "'")
    .trim();
}

function toMonospaceTable_(rows) {
  const widths = [];
  for (const r of rows) r.forEach((c, i) => widths[i] = Math.max(widths[i] || 0, String(c ?? '').length));
  const pad = (v, i) => String(v ?? '').padEnd(widths[i], ' ');
  return rows.map(r => r.map(pad).join('  ')).join('\n');
}

/** Groups lines so each group, joined with newlines, fits in maxChars. */
function chunk_(lines, maxChars) {
  const groups = [];
  let current = [];
  let size = 0;
  for (const line of lines) {
    const add = line.length + 1;
    if (current.length && size + add > maxChars) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(line);
    size += add;
  }
  if (current.length) groups.push(current);
  return groups;
}

/**
 * Slack messages for the rows. Each message is a complete table with its own
 * header row and code block, so a long alert never arrives broken.
 */
function buildMessages_(rows, testMode) {
  const title = `*${testMode ? '[TEST MODE] ' : ''}${CONFIG.subject}*`;
  if (rows.length === 0) return testMode ? [`${title}\n_No data rows found._`] : [];

  const lines = toMonospaceTable_([HEADERS, ...rows]).split('\n');
  const headerLine = lines[0];
  // Room left after the title, the part label " (99/99)", the header and the fences.
  const budget = Math.max(CONFIG.maxMessageChars - title.length - headerLine.length - 20, 200);
  const groups = chunk_(lines.slice(1), budget);

  return groups.map((group, i) => {
    const part = groups.length > 1 ? ` (${i + 1}/${groups.length})` : '';
    return `${title}${part}\n\`\`\`\n${headerLine}\n${group.join('\n')}\n\`\`\``;
  });
}

/***** SLACK *****/

/** Posts one message. Retries once if Slack is busy (429) or failing (5xx). */
function postToSlack_(text) {
  const webhook = PropertiesService.getScriptProperties().getProperty(WEBHOOK_PROP_KEY);
  if (!webhook) {
    throw new Error(`Script property ${WEBHOOK_PROP_KEY} is not set. See docs/SETUP.md.`);
  }

  const request = {
    method: 'post',
    headers: { 'Content-Type': 'application/json' },
    payload: JSON.stringify({ text }),
    muteHttpExceptions: true
  };

  let code;
  let body;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const resp = UrlFetchApp.fetch(webhook, request);
    code = resp.getResponseCode();
    body = resp.getContentText();
    Logger.log(`Slack post -> ${code} ${body}`);
    const retry = (code === 429 || code >= 500) && attempt === 1;
    if (!retry) break;
    Utilities.sleep(2000);
  }
  if (code !== 200 || body !== 'ok') throw new Error(`Slack error ${code}: ${body}`);
}
