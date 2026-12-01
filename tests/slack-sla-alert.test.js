const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript, row, SCRIPT_SOURCE } = require('./load-script.js');

const FENCE = /```/g;
const fences = (text) => (text.match(FENCE) || []).length;

test('hour windows: each whole hour covers h up to h+1', () => {
  const { run } = loadScript();
  const cases = [
    [1.5, 1], [2.93, 2], [3, 3], [3.99, 3], [1, 1],
    [4, null], [0.99, null], [0, null], [-1, null], [NaN, null]
  ];
  for (const [hours, expected] of cases) {
    assert.equal(run(`alertWindow_(${hours})`), expected, `hours_left ${hours}`);
  }
});

test('hour windows: a value a hair under a whole hour still counts as that hour', () => {
  const { run } = loadScript();
  assert.equal(run('alertWindow_(2.9999999999)'), 3);
});

test('hour windows: custom windows from CONFIG.matchHours are used', () => {
  const { run } = loadScript();
  run('CONFIG.matchHours = new Set([4, 6])');
  assert.equal(run('alertWindow_(4.5)'), 4);
  assert.equal(run('alertWindow_(5.5)'), null);
  assert.equal(run('alertWindow_(1.5)'), null);
});

test('reading hours_left: numbers, text, blanks and dates', () => {
  const { run } = loadScript();
  assert.equal(run("parseHoursLeft_(2, '2')"), 2);
  assert.equal(run("parseHoursLeft_(1.5, '1.50')"), 1.5);
  assert.equal(run("parseHoursLeft_('2 hrs', '2 hrs')"), 2);
  assert.equal(run("parseHoursLeft_('1,5 h', '1,5 h')"), 1.5);
  assert.equal(run("parseHoursLeft_('-0.5', '-0.5')"), -0.5);
  assert.ok(Number.isNaN(run("parseHoursLeft_('', '')")), 'blank cell');
  assert.ok(Number.isNaN(run("parseHoursLeft_(null, '')")), 'null cell');
  assert.ok(Number.isNaN(run("parseHoursLeft_('n/a', 'n/a')")), 'text with no number');
  assert.ok(Number.isNaN(run("parseHoursLeft_(new Date(2025, 0, 1, 2, 30), '2:30:00')")), 'date or duration cell');
});

test('hourly alert posts only the trailers inside the windows', () => {
  const { run, texts } = loadScript({
    rows: [
      row('REF-1001', 0.5),
      row('REF-1002', 1.5),
      row('REF-1003', 2.93),
      row('REF-1004', 3),
      row('REF-1005', 4.2),
      row('REF-1006', ''),
      row('REF-1007', 'late')
    ]
  });
  run('sendHourlyAlertToSlack()');
  const sent = texts();
  assert.equal(sent.length, 1);
  const msg = sent[0];
  assert.match(msg, /^\*Scheduled Status Update\*\n```\n/);
  assert.match(msg, /id_ref\s+unit_number\s+due_day\s+due_time\s+hours_left/);
  for (const id of ['REF-1002', 'REF-1003', 'REF-1004']) assert.ok(msg.includes(id), id + ' should be sent');
  for (const id of ['REF-1001', 'REF-1005', 'REF-1006', 'REF-1007']) assert.ok(!msg.includes(id), id + ' should not be sent');
  assert.equal(fences(msg), 2);
  assert.ok(!msg.includes('TEST MODE'));
});

test('hourly alert stays quiet when nothing is in a window', () => {
  const { run, texts } = loadScript({ rows: [row('REF-1001', 0.2), row('REF-1002', 7)] });
  run('sendHourlyAlertToSlack()');
  assert.deepEqual(texts(), []);
});

test('hourly alert stays quiet on a sheet with only the header row', () => {
  const { run, texts } = loadScript({ rows: [] });
  run('sendHourlyAlertToSlack()');
  assert.deepEqual(texts(), []);
});

test('long alerts are split by rows and every part is a complete table', () => {
  const rows = Array.from({ length: 80 }, (_, i) => row('REF-' + (2000 + i), 2.5));
  const { run, texts, fake } = loadScript({ rows });
  run('sendHourlyAlertToSlack()');
  const sent = texts();
  assert.ok(sent.length >= 2, 'expected more than one message, got ' + sent.length);
  sent.forEach((msg, i) => {
    assert.ok(msg.length <= 3500, `part ${i + 1} is ${msg.length} characters`);
    assert.equal(fences(msg), 2, `part ${i + 1} fences`);
    assert.match(msg, new RegExp(`^\\*Scheduled Status Update\\* \\(${i + 1}/${sent.length}\\)\\n`));
    assert.match(msg, /id_ref\s+unit_number/);
  });
  for (let i = 0; i < 80; i++) {
    const id = 'REF-' + (2000 + i);
    const count = sent.filter((m) => m.includes(id)).length;
    assert.equal(count, 1, id + ' should appear exactly once');
  }
  assert.deepEqual(fake.record.sleeps, Array(sent.length - 1).fill(1000), 'one-second pause between parts');
});

test('sendTestAlert posts every non-blank row, marked as a test', () => {
  const { run, texts } = loadScript({
    rows: [row('REF-1001', 0.2), ['', '', '', '', ''], row('REF-1002', 9)]
  });
  run('sendTestAlert()');
  const sent = texts();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^\*\[TEST MODE\] Scheduled Status Update\*/);
  assert.ok(sent[0].includes('REF-1001') && sent[0].includes('REF-1002'));
  const tableLines = sent[0].split('\n').filter((l) => l && !l.startsWith('*') && l !== '```');
  assert.equal(tableLines.length, 3, 'header plus two rows, blank row skipped');
});

test('sendTestAlert on an empty sheet says so', () => {
  const { run, texts } = loadScript({ rows: [] });
  run('sendTestAlert()');
  assert.deepEqual(texts(), ['*[TEST MODE] Scheduled Status Update*\n_No data rows found._']);
});

test('there is no test-mode switch that the hourly trigger could be left on', () => {
  const { run } = loadScript();
  assert.equal(run("'testMode' in CONFIG"), false);
});

test('a cell cannot close the code block early', () => {
  const { run, texts } = loadScript({ rows: [['REF-1001', 'TR```x', 'Thu', '14:00', 2]] });
  run('sendHourlyAlertToSlack()');
  assert.equal(fences(texts()[0]), 2);
});

test('missing webhook gives a clear error', () => {
  const { run } = loadScript({ rows: [row('REF-1001', 2)], noWebhook: true });
  assert.throws(() => run('sendHourlyAlertToSlack()'), /SLACK_WEBHOOK_URL/);
});

test('missing sheet gives a clear error', () => {
  const { run } = loadScript();
  run("CONFIG.sheetName = 'Nope'");
  assert.throws(() => run('sendHourlyAlertToSlack()'), /Sheet "Nope" not found/);
});

test('Slack 500 is retried once and then succeeds', () => {
  const { run, fake } = loadScript({
    rows: [row('REF-1001', 2)],
    slack: (url, params, attempt) => (attempt === 1 ? { code: 500, body: 'oops' } : { code: 200, body: 'ok' })
  });
  run('sendHourlyAlertToSlack()');
  assert.deepEqual(fake.record.requests.map((r) => r.code), [500, 200]);
});

test('Slack 500 twice raises an error', () => {
  const { run, fake } = loadScript({ rows: [row('REF-1001', 2)], slack: () => ({ code: 500, body: 'oops' }) });
  assert.throws(() => run('sendHourlyAlertToSlack()'), /Slack error 500/);
  assert.equal(fake.record.requests.length, 2);
});

test('a dead webhook (404) is not retried', () => {
  const { run, fake } = loadScript({ rows: [row('REF-1001', 2)], slack: () => ({ code: 404, body: 'no_service' }) });
  assert.throws(() => run('sendHourlyAlertToSlack()'), /Slack error 404: no_service/);
  assert.equal(fake.record.requests.length, 1);
});

test('installHourlyTrigger can be run twice and leaves one trigger', () => {
  const { run, fake } = loadScript();
  run('installHourlyTrigger()');
  run('installHourlyTrigger()');
  const triggers = fake.record.triggers;
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].getHandlerFunction(), 'sendHourlyAlertToSlack');
  assert.equal(triggers[0].everyHours, 1);
  assert.equal(triggers[0].nearMinute, 5);
});

test('the "Hello, World!" helper and the paste-your-webhook helper are gone', () => {
  const { run } = loadScript();
  assert.equal(run('typeof slackPing'), 'undefined');
  assert.equal(run('typeof SET_SLACK_WEBHOOK_ONCE'), 'undefined');
  assert.ok(!SCRIPT_SOURCE.includes('Hello, World'));
  assert.ok(!/hooks\.slack\.com/.test(SCRIPT_SOURCE), 'no webhook URL in the file');
});

test('the sample sheet posts the four trailers the setup guide promises', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const lines = fs.readFileSync(path.join(__dirname, '..', 'sample-data', 'trailers.csv'), 'utf8').trim().split('\n');
  assert.equal(lines[0], 'id_ref,unit_number,due_day,due_time,hours_left');
  const rows = lines.slice(1).map((l) => {
    const [id, unit, day, time, hours] = l.split(',');
    return [id, unit, day, time, Number(hours)];
  });
  const { run, texts } = loadScript({ rows });
  run('sendHourlyAlertToSlack()');
  const sent = texts();
  assert.equal(sent.length, 1);
  const picked = rows.filter((r) => sent[0].includes(r[0])).map((r) => r[4]);
  assert.deepEqual(picked, [1.5, 2.25, 2.9, 3.4]);
});
