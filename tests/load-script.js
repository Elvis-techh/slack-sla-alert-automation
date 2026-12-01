// Loads Slack_SLA_Alert.js into a sandbox where the Google services are the
// fakes from demo/fake-google.js, the same ones the browser demo uses.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const FakeGoogle = require('../demo/fake-google.js');

const SCRIPT_PATH = path.join(__dirname, '..', 'Slack_SLA_Alert.js');
const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');

const HEADER = ['id_ref', 'unit_number', 'due_day', 'due_time', 'hours_left'];
const WEBHOOK = 'https://example.invalid/fake-webhook';

/**
 * @param {Object} [opts]
 * @param {Array[]} [opts.rows] Data rows (header is added). Cells may be
 *   plain values or { v: raw, d: 'display' }.
 * @param {boolean} [opts.noWebhook] Leave the webhook property unset.
 * @param {Function} [opts.slack] Reply chooser, see fake-google.js.
 */
function loadScript(opts = {}) {
  const rows = opts.rows || [];
  const fake = FakeGoogle.create({
    sheets: { Trailers: () => [HEADER, ...rows] },
    properties: opts.noWebhook ? {} : { SLACK_WEBHOOK_URL: WEBHOOK },
    slack: opts.slack
  });
  const context = vm.createContext({ ...fake.globals });
  vm.runInContext(SCRIPT_SOURCE, context, { filename: 'Slack_SLA_Alert.js' });
  vm.runInContext("CONFIG.spreadsheetId = 'test-sheet'; CONFIG.sheetName = 'Trailers';", context);
  const run = (code) => vm.runInContext(code, context);
  const texts = () => fake.record.requests.map((r) => r.payload && r.payload.text);
  return { run, fake, texts, context };
}

/** A data row whose hours_left cell holds `hours` (number, text or blank). */
function row(id, hours) {
  return [id, 'TR-' + id.slice(-4), 'Thu', '14:00', hours];
}

module.exports = { loadScript, row, SCRIPT_SOURCE, HEADER };
