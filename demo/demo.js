// Drives the demo page. The alert logic is not here: every check calls the
// real functions from Slack_SLA_Alert.js, with Google Sheets and Slack
// replaced by the stand-ins in fake-google.js.
'use strict';
{
  // Text the page writes while it runs, kept together for translation.
  const TEXT = {
    posted: (time, rows, posts) => `${time}: ${rows} trailer${rows === 1 ? '' : 's'} in the windows, ${posts} message${posts === 1 ? '' : 's'} posted to Slack.`,
    quiet: (time) => `${time}: no trailers in the windows, so nothing was posted. The real script stays quiet too.`,
    test: (time, posts) => `${time}: test alert posted with every row (${posts} message${posts === 1 ? '' : 's'}).`,
    error: (msg) => `The script stopped with an error: ${msg}`,
    added: (id, hours) => `Added ${id}, due in ${hours} hours. Press "Run check now" to see if it is posted.`,
    badInput: 'Type a number of hours from 0 to 24.',
    allLate: 'Every trailer is past its deadline. Press Reset to start again.',
    noWindows: 'No windows are selected, so the next check will post nothing.',
    windowsSet: (list) => `Alert windows: ${list}. Coloured rows show what the next check will post.`,
    empty: 'No alerts yet. Press "Next hour" or "Run check now".',
    late: 'late',
    play: 'Play',
    pause: 'Pause',
    started: (fn) => `Execution started: ${fn}`,
    done: 'Execution completed',
    lines: (n) => `(${n} line${n === 1 ? '' : 's'})`
  };

  // Made-up trailers. Minutes after the start time until each is due.
  const SEED = [
    [36, 'REF-24017', 'TR-4821'], [90, 'REF-24018', 'TR-5390'], [135, 'REF-24019', 'TR-3307'],
    [174, 'REF-24020', 'TR-6142'], [204, 'REF-24021', 'TR-2275'], [246, 'REF-24022', 'TR-7718'],
    [330, 'REF-24023', 'TR-4469'], [405, 'REF-24024', 'TR-5803'], [492, 'REF-24025', 'TR-3951'],
    [594, 'REF-24026', 'TR-6624'], [738, 'REF-24027', 'TR-2087'], [900, 'REF-24028', 'TR-7136']
  ];
  const DAYS = ['Thu 4 Dec', 'Fri 5 Dec', 'Sat 6 Dec', 'Sun 7 Dec', 'Mon 8 Dec'];
  const START = 6 * 60 + 5; // Thursday 06:05, five minutes past the hour like the trigger
  const WINDOW_CHOICES = [1, 2, 3, 4, 5, 6];
  const DEFAULT_WINDOWS = [1, 2, 3];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');
  const narrow = window.matchMedia('(max-width: 760px)');
  const smooth = window.matchMedia('(prefers-reduced-motion: no-preference)');

  let state;
  let timer = null;
  let unread = 0;

  function freshState() {
    return {
      now: START,
      trailers: SEED.map(([mins, id, unit]) => ({ id, unit, due: START + mins, added: false })),
      nextRef: 24029,
      messages: [],
      log: []
    };
  }

  const dayOf = (min) => DAYS[Math.floor(min / 1440)] || `Day ${Math.floor(min / 1440) + 1}`;
  const hhmm = (min) => `${pad2(Math.floor((min % 1440) / 60))}:${pad2(min % 60)}`;
  const clockText = (min) => `${dayOf(min).slice(0, 3)} ${hhmm(min)}`;
  const hoursLeft = (t) => Math.round(((t.due - state.now) / 60) * 100) / 100;

  // The sheet the script reads: header row, then one row per trailer.
  function sheetRows() {
    return [HEADERS].concat(state.trailers.map((t) => {
      const h = hoursLeft(t);
      return [t.id, t.unit, dayOf(t.due), hhmm(t.due), { v: h, d: h.toFixed(2) }];
    }));
  }

  const fake = FakeGoogle.create({
    sheets: { Trailers: sheetRows },
    properties: { SLACK_WEBHOOK_URL: 'https://example.invalid/demo-webhook' },
    clock: () => state.now
  });
  Object.assign(window, fake.globals);
  CONFIG.spreadsheetId = 'demo-sheet';
  CONFIG.sheetName = 'Trailers';

  function addLog(message, isError) {
    state.log.push({ at: state.now, message, isError: Boolean(isError) });
  }

  function setStatus(text) {
    $('status').textContent = text;
  }

  // Runs one of the script's entry points, as the trigger or the Run button would.
  function runScript(fnName, manual) {
    const fn = fnName === 'sendTestAlert' ? sendTestAlert : sendHourlyAlertToSlack;
    const reqStart = fake.record.requests.length;
    const logStart = fake.record.log.length;
    addLog(TEXT.started(fnName));
    let error = null;
    try {
      fn();
    } catch (e) {
      error = e;
    }
    fake.record.log.slice(logStart).forEach((line) => addLog(line.message));
    addLog(error ? `Error: ${error.message}` : TEXT.done, Boolean(error));

    const posts = fake.record.requests.slice(reqStart).filter((r) => r.code === 200 && r.payload);
    posts.forEach((r) => state.messages.push({ text: r.payload.text, at: state.now }));

    const time = clockText(state.now);
    if (error) setStatus(TEXT.error(error.message));
    else if (fnName === 'sendTestAlert') setStatus(TEXT.test(time, posts.length));
    else {
      const picked = state.trailers.filter((t) => alertWindow_(hoursLeft(t)) !== null).length;
      setStatus(picked ? TEXT.posted(time, picked, posts.length) : TEXT.quiet(time));
    }

    state.trailers.forEach((t) => { t.added = false; });
    if (posts.length && narrow.matches && $('board').dataset.view !== 'slack') {
      if (manual) setView('slack');
      else unread += posts.length;
    }
    render();
  }

  function nextHour(manual) {
    if (state.trailers.every((t) => hoursLeft(t) - 1 < 0)) {
      setStatus(TEXT.allLate);
      return false;
    }
    state.now += 60;
    runScript('sendHourlyAlertToSlack', manual);
    return true;
  }

  function setPlaying(on) {
    clearInterval(timer);
    timer = null;
    if (on && nextHour(false)) {
      timer = setInterval(() => { if (!nextHour(false)) setPlaying(false); }, 3000);
    }
    const playing = Boolean(timer);
    $('play').setAttribute('aria-pressed', String(playing));
    $('play').textContent = playing ? TEXT.pause : TEXT.play;
  }

  function setView(view) {
    $('board').dataset.view = view;
    document.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    if (view === 'slack') unread = 0;
    renderUnread();
    if (view === 'slack') scrollFeed();
  }

  // Slack mrkdwn, only the parts the script uses: *bold*, _italic_ and ``` blocks.
  function mrkdwn(text) {
    return text.split('```').map((part, i) => {
      const body = part.replace(/^\n+|\n+$/g, '');
      if (i % 2) return `<pre>${esc(body)}</pre>`;
      return esc(body)
        .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
        .replace(/(^|\s)_([^_\n]+)_/g, '$1<em>$2</em>')
        .replace(/\n/g, '<br>');
    }).join('');
  }

  function renderGrid() {
    const head = '<thead><tr><th class="rn"></th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th class="flag">Alert</th></tr></thead>';
    const hdr = `<tr class="hdr"><td class="rn">1</td>${HEADERS.map((h) => `<td>${esc(h)}</td>`).join('')}<td class="flag"></td></tr>`;
    const rows = state.trailers.map((t, i) => {
      const h = hoursLeft(t);
      const w = alertWindow_(h);
      const tone = w === null ? (h < 0 ? 'late' : '') : `w${Math.min(w, 3)}`;
      const flag = w !== null ? `<span class="badge ${tone}">${w} h</span>` : (h < 0 ? `<span class="muted">${TEXT.late}</span>` : '');
      return `<tr class="${tone}${t.added ? ' new' : ''}"><td class="rn">${i + 2}</td><td>${esc(t.id)}</td><td>${esc(t.unit)}</td>` +
        `<td>${esc(dayOf(t.due))}</td><td>${hhmm(t.due)}</td><td class="num">${h.toFixed(2)}</td><td class="flag">${flag}</td></tr>`;
    }).join('');
    $('grid').innerHTML = `${head}<tbody>${hdr}${rows}</tbody>`;
  }

  function renderFeed() {
    const feed = $('feed');
    if (!state.messages.length) {
      feed.innerHTML = `<li class="empty">${esc(TEXT.empty)}</li>`;
      return;
    }
    feed.innerHTML = state.messages.map((m) =>
      `<li class="msg"><div class="avatar" aria-hidden="true">SLA</div><div><div class="meta"><strong>SLA Alerts</strong>` +
      `<span class="app">APP</span><time>${clockText(m.at)}</time></div><div class="text">${mrkdwn(m.text)}</div></div></li>`
    ).join('');
    scrollFeed();
  }

  function scrollFeed() {
    const feed = $('feed');
    feed.scrollTo({ top: feed.scrollHeight, behavior: smooth.matches ? 'smooth' : 'auto' });
  }

  function renderLog() {
    $('log').innerHTML = state.log.map((l) =>
      `<li${l.isError ? ' class="err"' : ''}><time>${clockText(l.at)}</time><span>${esc(l.message)}</span></li>`
    ).join('');
    $('log-count').textContent = TEXT.lines(state.log.length);
  }

  function renderUnread() {
    const badge = $('unread');
    badge.hidden = unread === 0;
    badge.textContent = unread ? String(unread) : '';
  }

  function renderChips() {
    $('chips').innerHTML = WINDOW_CHOICES.map((h) =>
      `<button type="button" data-hour="${h}" aria-pressed="${CONFIG.matchHours.has(h)}" aria-label="Window ${h} hours">${h}</button>`
    ).join('');
  }

  function render() {
    $('clock').textContent = clockText(state.now);
    renderGrid();
    renderFeed();
    renderLog();
    renderUnread();
  }

  function reset() {
    setPlaying(false);
    state = freshState();
    unread = 0;
    CONFIG.matchHours = new Set(DEFAULT_WINDOWS);
    renderChips();
    // Open mid-shift: the 05:05 and 06:05 checks have already posted.
    state.now = START - 60;
    runScript('sendHourlyAlertToSlack', false);
    state.now = START;
    runScript('sendHourlyAlertToSlack', false);
  }

  $('next').addEventListener('click', () => { setPlaying(false); nextHour(true); });
  $('play').addEventListener('click', () => setPlaying(!timer));
  $('run').addEventListener('click', () => runScript('sendHourlyAlertToSlack', true));
  $('test').addEventListener('click', () => runScript('sendTestAlert', true));
  $('reset').addEventListener('click', reset);

  $('chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hour]');
    if (!btn) return;
    const hour = Number(btn.dataset.hour);
    const next = new Set(CONFIG.matchHours);
    if (next.has(hour)) next.delete(hour); else next.add(hour);
    CONFIG.matchHours = next;
    btn.setAttribute('aria-pressed', String(next.has(hour)));
    const list = [...next].sort((a, b) => a - b).join(', ');
    setStatus(next.size ? TEXT.windowsSet(list) : TEXT.noWindows);
    renderGrid();
  });

  $('add').addEventListener('submit', (e) => {
    e.preventDefault();
    const hours = Number(String($('due').value).replace(',', '.'));
    if (!Number.isFinite(hours) || hours < 0 || hours > 24 || $('due').value === '') {
      setStatus(TEXT.badInput);
      return;
    }
    const id = `REF-${state.nextRef++}`;
    const unit = `TR-${8100 + (state.nextRef % 90) * 11}`;
    state.trailers.push({ id, unit, due: state.now + Math.round(hours * 60), added: true });
    setStatus(TEXT.added(id, hours));
    renderGrid();
  });

  document.querySelectorAll('.switch button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  reset();
}
