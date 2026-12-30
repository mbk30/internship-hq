{
const T = '__TOKEN__', $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pl = (n, w, many) => n + ' ' + (n === 1 ? w : many || w + 's');
const web = u => /^https?:/.test(u) ? esc(u) : '#';
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const noon = d => new Date(d.slice(0, 10) + 'T12:00');
const plus = (d, n) => { const x = noon(d); x.setDate(x.getDate() + n); return iso(x); };
const day = d => d ? noon(d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}) : '';
const gap = d => Math.round((noon(d) - noon(S.today)) / 864e5);
const when = d => { const g = gap(d); return g === 0 ? 'today' : g === 1 ? 'tomorrow' : g < 0 ? pl(-g, 'day') + ' late' : 'in ' + pl(g, 'day'); };
const heat = d => gap(d) < 0 ? 'red' : gap(d) <= 2 ? 'amber' : 'dim';
const I = Object.fromEntries(Object.entries({
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z', discover: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.500l-2 5-5 2 2-5z', apply: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  sites: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1',
  roles: 'M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9 7V4h6v3M4 12h16', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', reports: 'M5 20V11M12 20V4M19 20v-6', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  todo: 'M4 6l1.500 1.500L8 5M4 13l1.500 1.500L8 12M12 6h8M12 13h8M12 19h8', notes: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', rail: 'M4 5h16v14H4zM15 5v14', plus: 'M12 5v14M5 12h14',
}).map(([k, d]) => [k, `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`]));
const PAGES = [['home', 'Dashboard'], ['discover', 'Discover'], ['sites', 'Job boards'], ['apply', 'Apply'], ['roles', 'Applications'], ['calendar', 'Calendar'], ['reports', 'Reports'], ['settings', 'Settings']];
const COLS = [['shortlist', 'To apply'], ['applied', 'Applied'], ['interview', 'Interview'], ['offer', 'Offer'], ['rejected', 'Not moving forward']];
const NAMES = {new: 'Discover', shortlist: 'To apply', unsure: 'Not confirmed', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Not moving forward', skipped: 'Skipped', closed: 'Posting closed'};
const start = location.hash.slice(1);
let S = null, tab = PAGES.some(p => p[0] === start) ? start : 'home', cur = '', drawn = '', find = '', undo = null, noted = null, busy = false, filter = 'active', view = 'list', deck = 'pipeline', range = 30, month = '', pics = false, rail = true, lastRail = '';
const of = (...s) => S.roles.filter(r => s.includes(r.stage)), at = l => S.roles.filter(r => r.lane === l), role = u => S.roles.find(r => r.url === u);
const asks = () => S.questions.filter(q => q.waiting), sent = () => S.roles.filter(r => r.applied_on && ['applied', 'interview', 'offer', 'rejected'].includes(r.stage));
const alive = r => !['skipped', 'closed', 'rejected'].includes(r.stage), todoNow = () => S.todos.filter(t => t.day && t.day <= S.today && (!t.done || t.done === S.today));
const dues = () => S.roles.filter(r => r.due && alive(r) && !(r.stage === 'new' && gap(r.due) < 0)).sort((a, b) => a.due < b.due ? -1 : 1);

async function api(path, body) {
  let r, d;
  try {
    r = await fetch('/api/' + path, {method: body ? 'POST' : 'GET', headers: {'X-Token': T, 'Content-Type': 'application/json'}, body: body ? JSON.stringify(body) : undefined});
    d = await r.json();
  } catch (e) {
    $('#live').hidden = false;
    $('#live').innerHTML = '<div><div class="t"><strong>Internship HQ is closed</strong><p>Open the app again, then come back here.</p></div></div>';
    drawn = ''; return null;
  }
  if (!r.ok) { toast(d.error); return null; }
  S = d; draw(); return d;
}
let tt;
function toast(text, back) {
  $('#toast').hidden = false; undo = back || null;
  $('#toast').innerHTML = `<span>${esc(text)}</span>${back ? '<button data-undo>Undo</button>' : '<button data-hush>OK</button>'}`;
  clearTimeout(tt); tt = setTimeout(() => $('#toast').hidden = true, 9000);
}
async function move(url, stage) {
  const r = role(url), was = r.stage;
  if (was !== stage && await api('move', {url, stage})) toast(`${r.company}: ${NAMES[stage]}`, () => api('move', {url, stage: was}));
}

/* ---------- live bar ---------- */
function live() {
  const r = S.run, w = r.waiting;
  if (w) {
    const how = {
      code: [`${esc(w.company)} emailed you a security code`, 'Open your NYU email, type the code into the bot\'s Chrome window, and press Submit there.'],
      refused: [`${esc(w.company)} wants something fixed`, 'Look for red messages in the bot\'s Chrome window, fix them, and press Submit there.'],
      nobutton: [`Press Submit for ${esc(w.company)}`, 'The bot couldn\'t find the Submit button. Press it in the bot\'s Chrome window.'],
      check: [`Did ${esc(w.company)} go through?`, 'The form is still open in the bot\'s Chrome window. Finish anything it asks for and press Submit there.'],
      together: [`Finish ${esc(w.company)} in the bot's Chrome window`, w.filled.length ? `${pl(w.filled.length, 'box', 'boxes')} filled in. The ones outlined in orange are yours. Check everything, then press Submit there.` : `Sign in or press Apply there until you see the form, then choose "Fill in this page". Resume: ${esc(w.resume)}`],
    }[w.why];
    return `<div><div class="t"><strong>${w.gone ? 'You closed the window. Did you submit it?' : how[0]}</strong><p>${w.gone ? 'If you did, look for their confirmation email.' : how[1] + ' It\'s marked as applied when the site confirms.'}</p></div>
      <div class="row"><button class="go" data-reply="applied">I submitted it</button>${w.why === 'together' && !w.gone ? '<button data-reply="again">Fill in this page</button>' : ''}<button data-reply="later">Not sent, do it later</button></div></div>`;
  }
  if (!r.kind) return '';
  const p = r.total ? Math.round(r.done / r.total * 100) : 0, t = {find: 'Looking for new roles', fill: 'Filling in forms', send: 'Sending applications', together: 'Opening the form'}[r.kind];
  return `<div><div class="t"><strong>${t}${r.total > 1 ? `: ${Math.min(r.done + 1, r.total)} of ${r.total}` : ''}</strong><p>${esc(r.now)}${r.kind === 'fill' ? '. Nothing is being sent.' : ''}</p>${r.total ? `<div class="track" role="progressbar" aria-label="Progress" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p}%"></i></div>` : ''}</div>${r.kind === 'find' ? '' : `<button data-stop ${r.stopping ? 'disabled' : ''}>${r.stopping ? 'Stopping after this one' : 'Stop'}</button>`}</div>`;
}


/* ---------- themes ---------- */
const THEMES = {night: ['Night', '#08090b', '#4fb3e8'], ink: ['Ink', '#070b1a', '#7c93ff'], forest: ['Forest', '#07100c', '#4cc38a'], plum: ['Plum', '#110918', '#c58bff'], ember: ['Ember', '#140c07', '#ff9a4d'], contrast: ['High contrast', '#000000', '#ffd84d'], light: ['Light', '#eceff3', '#1769d2'], paper: ['Paper', '#ebe6dc', '#a8480f'], mint: ['Mint', '#e2eee8', '#0b7a54']};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = h => { const [r, g, b] = rgb(h).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
function palette(base, acc, strong) {
  const dark = lum(base) < .3, w = dark ? '#ffffff' : '#10151c';
  return {base, bg: dark ? mix(base, w, .03) : mix(base, '#ffffff', .72), card: dark ? mix(base, w, .06) : mix(base, '#ffffff', .93), lift: dark ? mix(base, w, .105) : mix(base, '#ffffff', .25), line: mix(base, w, strong ? .42 : dark ? .16 : .14),
    ink: dark ? '#f3f5f7' : '#12181f', dim: mix(base, w, strong ? .82 : dark ? .62 : .66), acc, onacc: lum(acc) > .32 ? '#0a1016' : '#ffffff', red: dark ? '#ff7a72' : '#b3261e', amber: dark ? '#f2c14b' : '#8a5a00', green: dark ? '#55c98e' : '#0c7a43', shade: dark ? 'rgba(0,0,0,.5)' : 'rgba(30,40,60,.13)'};
}
function paint() {
  const l = S.look || {}, t = THEMES[l.theme] || THEMES.night, p = palette(t[1], l.accent || t[2], l.theme === 'contrast');
  for (const k in p) document.documentElement.style.setProperty('--' + k, p[k]);
  document.documentElement.style.colorScheme = lum(t[1]) < .3 ? 'dark' : 'light';
}

/* ---------- pieces ---------- */
const dot = s => `<i class="dot ${s}"></i>`;
function ring(p) { const c = 2 * Math.PI * 19; return `<svg width="50" height="50" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="19" fill="none" stroke="var(--line)" stroke-width="5"/><circle cx="25" cy="25" r="19" fill="none" stroke="var(--acc)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c * Math.min(1, p)} ${c}" transform="rotate(-90 25 25)" ${p ? '' : 'opacity="0"'}/></svg>`; }
function line(vals, name, color) {
  const w = 254, h = 58, m = Math.max(1, ...vals), x = i => 3 + i / (vals.length - 1) * (w - 6), y = v => h - 4 - v / m * (h - 12);
  const pts = vals.map((v, i) => [x(i), y(v)]); let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length; i++) { const c = (pts[i - 1][0] + pts[i][0]) / 2; d += `C${c} ${pts[i - 1][1]} ${c} ${pts[i][1]} ${pts[i]}`; }
  const t = vals.reduce((a, b) => a + b, 0);
  return `<div style="margin-top:12px"><div class="kv"><span>${name}</span><b>${t}</b></div><svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${name}: ${t} in ${pl(vals.length, 'day')}"><path d="${d}L${w - 3} ${h - 4}L3 ${h - 4}Z" fill="${color}" opacity=".14"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8"/><circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="3" fill="${color}"/></svg></div>`;
}
const series = (n, f) => [...Array(n)].map((_, i) => f(plus(S.today, i - n + 1)));
const logged = (d, words) => S.roles.reduce((a, r) => a + r.log.filter(l => l.at.slice(0, 10) === d && words.test(l.what)).length, 0);
const seg = (name, now, opts) => `<div class="seg">${opts.map(([k, t]) => `<button data-set="${name}" data-v="${k}" aria-pressed="${String(k) === String(now)}">${t}</button>`).join('')}</div>`;
const monday = d => plus(d, -((noon(d).getDay() + 6) % 7));
const thisWeek = () => sent().filter(r => r.applied_on >= monday(S.today)).length;

/* ---------- dashboard ---------- */
function step() {
  const u = of('unsure').length, ready = at('ready').length, q = asks().length, o = at('open').length, y = at('yours').length, n = of('new').length;
  if (u) return [`Check on ${pl(u, 'application')}`, 'Submit was pressed but the site never confirmed. Say whether each one went through.', '<button data-set="filter" data-v="unsure" data-tab="roles">Check them</button>'];
  if (ready) return [`${pl(ready, 'application')} ready to send`, 'Look over the filled-in forms, then choose which to send.', '<button data-review>Review and send</button>'];
  if (q) return [`Answer ${pl(q, 'question')}`, `This moves ${pl(at('questions').length, 'application')} forward.`, '<button data-ask>Answer now</button>'];
  if (o) return [`Let the bot fill in ${pl(o, 'form')}`, 'It fills in what it knows. Nothing is sent.', '<button data-run="fill">Fill in forms</button>'];
  if (n) return [`Pick from ${pl(n, 'role')}`, 'Shortlist the ones you like. The bot only works on your shortlist.', '<button data-tab="discover">Start picking</button>'];
  if (y) return [`Finish ${pl(y, 'application')} yourself`, 'The bot can still fill in part of these.', '<button data-tab="apply">See them</button>'];
  return ['You\'re up to date', 'Early applications get read first, so look for new roles every couple of days.', '<button data-run="find">Find new roles</button>'];
}
function upnext() {
  const l = [...todoNow().filter(t => !t.done).map(t => `<div class="li"><button class="tick" data-tick="${t.id}" aria-label="Done: ${esc(t.text)}"></button><span class="w amber">today</span><span class="g wrap">${esc(t.text)}</span>${t.url && role(t.url) ? `<button class="pill" data-role="${esc(t.url)}">${dot(role(t.url).stage)}${esc(role(t.url).company)}</button>` : ''}</div>`),
    ...dues().slice(0, 7).map(r => `<div class="li"><button class="tick" data-did="${esc(r.url)}" aria-label="Done: ${esc(r.due_what)} ${esc(r.company)}"></button><span class="w ${heat(r.due)}">${when(r.due)}</span><span class="g wrap"><button class="name" data-role="${esc(r.url)}">${esc(r.due_what || 'Reminder')}: ${esc(r.company)}</button><small>${esc(r.title)}</small></span>${dot(r.stage)}</div>`)];
  return `<section class="box"><header><h3>Up next</h3><span class="dim">${l.length}</span><button class="link" data-todo>Add a task</button></header>${l.join('') || '<p class="pad dim">Nothing due. Reminders and today\'s tasks show up here.</p>'}</section>`;
}
function pipeline() {
  const n = [['shortlist', 'To apply', of('shortlist')], ['applied', 'Applied', of('applied', 'unsure')], ['interview', 'Interview', of('interview')], ['offer', 'Offer', of('offer')], ['rejected', 'Not moving forward', of('rejected')]];
  const who = l => l.length ? [...new Set(l.map(r => r.company))].slice(0, 3).join(', ') + (new Set(l.map(r => r.company)).size > 3 ? ' and more' : '') : 'None yet';
  return `<div class="flow"><button class="node new" data-tab="discover"><strong>${dot('new')}Roles found<b>${S.roles.length}</b></strong><small>${of('new').length} still to look at in Discover</small></button><ul class="kids">${n.map(([k, t, l]) => `<li><button class="node ${k} ${l.length ? 'done' : 'wait'}" data-set="filter" data-v="${k}" data-tab="roles"><strong>${dot(k)}${t}<b>${l.length}</b></strong><small>${esc(who(l))}</small></button></li>`).join('')}</ul></div>`;
}
function journey(r) {
  const hit = w => r.log.find(l => w.test(l.what)), date = l => l ? day(l.at) : '', order = ['new', 'shortlist', 'applied', 'interview', 'offer'], pos = r.stage === 'unsure' ? 2 : order.indexOf(r.stage), u = esc(r.url);
  const past = r.applied_on ? 2 : hit(/shortlist/i) ? 1 : 0, now = pos < 0 ? past : pos;
  const st = i => i < now ? 'done' : i === now ? pos < 0 ? 'done' : 'here' : 'wait';
  const tasks = S.todos.filter(t => t.url === r.url), open = tasks.filter(t => !t.done).length;
  const lane = {open: 'Waiting for the bot to fill it in', questions: pl(r.asks, 'question') + ' to answer', ready: 'Filled in, ready to send', yours: 'You finish this one'}[r.lane];
  const N = [['new', 'Found', r.posted ? 'Posted ' + day(r.posted) : 'Added ' + day(r.added)], ['shortlist', 'Shortlisted', now === 1 && lane || date(hit(/shortlist|added by you/i)) || (now > 1 ? 'Done' : '')], ['applied', r.stage === 'unsure' ? 'Sent? Not confirmed' : 'Applied', r.applied_on ? day(r.applied_on) : 'Not yet'],
    ['interview', 'Interview', r.due_what === 'Interview' && r.due ? day(r.due) : date(hit(/^Interview stage/)) || 'Not yet'], ['offer', 'Offer', date(hit(/^Offer/)) || 'Not yet']];
  const kids = i => i === 3 && tasks.length ? `<ul class="kids"><li><div class="node interview ${open ? '' : 'done'}"><strong>${dot('interview')}Prep<b>${tasks.length - open}/${tasks.length}</b></strong></div></li></ul>` : i === 1 && now === 1 && r.lane === 'questions' ? `<ul class="kids"><li><button class="node unsure" data-ask="${u}"><strong>${dot('unsure')}Answer ${pl(r.asks, 'question')}</strong></button></li></ul>` : '';
  return `<div class="flow"><div class="node"><strong>${esc(r.company)}</strong><small style="padding:0">${esc(r.title)}</small></div><ul class="kids">${N.map(([k, t, s], i) => `<li><div class="node ${k} ${st(i)}"><strong>${dot(k)}${t}</strong><small>${esc(s)}</small></div>${kids(i)}</li>`).join('')}${pos < 0 ? `<li><div class="node here ${r.stage}"><strong>${dot(r.stage)}${NAMES[r.stage]}</strong></div></li>` : ''}</ul></div>`;
}
const busyLog = () => S.run.log.slice(-9).reverse().map(l => `<div class="li"><span class="g" style="white-space:normal"><span class="${{good: 'green', bad: 'red'}[l.tone] || ''}">${esc(l.text)}</span>${l.name ? `<br><span class="dim sm">${esc(l.name)}</span>` : ''}</span></div>`).join('') || '<p class="pad dim">The bot hasn\'t done anything since you opened the app.</p>';
function active() { return S.roles.filter(r => ['unsure', 'applied', 'interview', 'offer', 'shortlist'].includes(r.stage)).sort((a, b) => ORDER[a.stage] - ORDER[b.stage] || b.score - a.score); }
const ORDER = {offer: 0, interview: 1, unsure: 2, applied: 3, shortlist: 4, new: 5, rejected: 6, skipped: 7, closed: 8};
let flip = 0;
function home() {
  const h = new Date().getHours(), [a, b, c] = step(), late = dues().filter(r => gap(r.due) < 0).length, l = active(), r = l[flip % (l.length || 1)];
  return `<div class="home"><div><span class="pill">${of('shortlist').length} to apply / ${sent().length} sent</span><h2 class="hi">Good ${h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${esc(S.name)}</h2><p class="lead">${late ? pl(late, 'reminder') + ' overdue. ' : ''}${thisWeek()} of ${+S.profile.weekly_goal || 10} applications sent this week.</p>
    <section class="next"><h3>${a}</h3><p>${b}</p>${S.run.kind ? '<strong>The bot is working. Progress is at the top.</strong>' : c}</section>${upnext()}</div>
    <div><div style="margin-bottom:12px">${seg('deck', deck, [['pipeline', 'Pipeline'], ['journey', 'Journey'], ['bot', 'Bot']])}</div><section class="box">${deck === 'pipeline' ? `<header><h3>Where everything is</h3></header>${pipeline()}` : deck === 'bot' ? `<header><h3>What the bot just did</h3></header>${busyLog()}` : r ? `<header><h3>${flip % l.length + 1} of ${l.length}</h3><button data-flip="-1">Back</button><button data-flip="1">Next</button><button data-role="${esc(r.url)}">Open</button></header>${journey(r)}` : '<p class="pad dim">Shortlist a role to see its journey.</p>'}</section></div></div>`;
}
function homeRail() {
  const g = +S.profile.weekly_goal || 10, w = thisWeek(), d = dues(), k = (t, v, f, c = '') => `<div class="kv"><span class="dim">${t}</span><button class="${c}" data-set="filter" data-v="${f}" data-tab="roles">${v}</button></div>`;
  return `<section><h3>This week</h3><div class="row" style="flex-wrap:nowrap;gap:14px">${ring(w / g)}<div><b style="font-size:21px">${w} of ${g}</b><p class="dim sm">${w >= g ? 'Goal reached' : pl(g - w, 'application') + ' to go'}</p></div></div></section>
    <section><h3>Status</h3>${k('To apply', of('shortlist').length, 'shortlist')}${k('Applied', of('applied').length, 'applied')}${of('unsure').length ? k('Not confirmed', of('unsure').length, 'unsure', 'amber') : ''}${k('Interview', of('interview').length, 'interview')}${k('Offer', of('offer').length, 'offer')}</section>
    <section><h3>Due</h3><div class="kv"><span class="dim">Overdue</span><b class="${d.some(r => gap(r.due) < 0) ? 'red' : ''}">${d.filter(r => gap(r.due) < 0).length}</b></div><div class="kv"><span class="dim">Today</span><b>${d.filter(r => gap(r.due) === 0).length + todoNow().filter(t => !t.done).length}</b></div><div class="kv"><span class="dim">Next 7 days</span><b>${d.filter(r => gap(r.due) > 0 && gap(r.due) <= 7).length}</b></div></section>
    <section><div class="row sp"><h3 style="margin:0">Activity</h3>${seg('range', range, [[14, '14d'], [30, '30d'], [45, '45d']])}</div>${line(series(range, d => sent().filter(r => r.applied_on === d).length), 'Applications sent', 'var(--acc)')}${line(series(range, d => logged(d, /shortlist/i)), 'Roles shortlisted', 'var(--dim)')}</section>`;
}

/* ---------- discover ---------- */
const pile = () => of('new').sort((a, b) => b.score - a.score || (a.posted < b.posted ? 1 : -1));
function facts(r) {
  const t = r.title, o = [], age = r.posted ? -gap(r.posted) : 99;
  if (/data|analy|insight/i.test(t)) o.push(['Data work, which is your major']);
  if (/\bai\b|machine learning|\bml\b|agent|llm/i.test(t)) o.push(['AI or machine learning']);
  if (age <= 7) o.push([`Posted ${age <= 0 ? 'today' : pl(age, 'day') + ' ago'}, so you'd be early`]);
  else if (age < 99) o.push([`Posted ${pl(age, 'day')} ago`, age > 30]);
  o.push(r.auto ? ['The bot can fill in and send this one'] : ['You\'d press Submit on this one, with help filling it in', 1]);
  if (r.due && r.due_what === 'Closes') o.push([`Closes ${day(r.due)}`, 1]);
  if (r.notes) o.push([r.notes[0].toUpperCase() + r.notes.slice(1), 1]);
  return o;
}
function discover() {
  const p = pile(), r = p[0];
  if (!r) return `<div class="deck head" style="display:block"><h2>You've been through every role</h2><p class="lead">Look for new ones every couple of days, or add a role you found somewhere else.</p><div class="row" style="margin-top:18px"><button class="go" data-run="find" ${S.run.kind ? 'disabled' : ''}>Find new roles</button><button data-add>Add a role by link</button></div></div>`;
  return `<div class="deck"><div class="head"><div><h2>Would you apply here?</h2><p class="lead">${pl(p.length, 'role')} left. The bot only works on the ones you shortlist.</p></div></div>
    <article class="show" id="show"><h3>${esc(r.company)}</h3><p class="role">${esc(r.title)}</p><p class="dim">${esc(r.location)}</p><ul>${facts(r).map(f => `<li class="${f[1] ? 'warn' : ''}">${esc(f[0])}</li>`).join('')}</ul><div class="row"><a class="btn" href="${web(r.link || r.url)}" target="_blank" rel="noopener">Read the posting</a></div></article>${p.length > 1 ? '<div class="under"></div>' : ''}${p.length > 2 ? '<div class="under"></div>' : ''}
    <div class="keys"><button data-swipe="skipped"><kbd>←</kbd> Skip</button><button class="go" data-swipe="shortlist">Shortlist <kbd>→</kbd></button></div>
    <p class="sm dim" style="text-align:center;margin-top:10px">Use the arrow keys to go faster. Press Z to undo.</p></div>`;
}
let last = null;
async function swipe(stage) {
  const r = pile()[0]; if (!r || busy) return; busy = true;
  $('#show')?.classList.add(stage === 'skipped' ? 'left' : 'right');
  await new Promise(f => setTimeout(f, 160));
  drawn = ''; last = r.url; await api('move', {url: r.url, stage}); busy = false;
}

/* ---------- handshake and linkedin ---------- */
// Both sites ban tools that read their pages, so nothing here touches them. You copy, you paste, this sorts it out.
const li = (words, place, more = '') => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(words)}&location=${encodeURIComponent(place)}&f_JT=I&f_TPR=r604800&sortBy=DD${more}`;
const LINKS = {Handshake: [['Open NYU Handshake', 'https://nyu.joinhandshake.com/']],
  LinkedIn: [['Data science, New York', li('data science intern', 'New York, NY')], ['AI and ML, New York', li('machine learning intern', 'New York, NY')], ['Data analyst, remote', li('data analyst intern', 'United States', '&f_WT=2')], ['My saved jobs', 'https://www.linkedin.com/my-items/saved-jobs/']]};
function sites() {
  const links = k => LINKS[k].map(([t, u]) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`).join('');
  const mine = k => { const l = S.roles.filter(r => r.source === k), a = l.filter(r => ['shortlist', 'unsure', 'applied', 'interview', 'offer'].includes(r.stage)).sort((x, y) => ORDER[x.stage] - ORDER[y.stage]); return `${a.slice(0, 8).map(r => `<div class="li">${dot(r.stage)}<span class="g wrap"><button class="name" data-role="${esc(r.url)}">${esc(r.company)}</button><small>${esc(r.title)}</small></span><span class="dim sm">${NAMES[r.stage]}</span></div>`).join('') || `<p class="pad dim">Nothing from ${k} yet.</p>`}${a.length > 8 ? `<p class="pad dim">And ${a.length - 8} more in Applications.</p>` : ''}`; };
  return `<div class="head"><div><h2>Handshake and LinkedIn</h2><p class="lead">Copy jobs from either site and paste them here. They join everything else you're tracking.</p></div></div>
    <section class="box pastebox"><div id="paste" class="paste" contenteditable="true" role="textbox" aria-label="Paste jobs here" data-hint="Click here and press Cmd V"></div><p class="dim">Copy one job, a whole list, your applications page, or a job alert email. You check everything before it's added.</p></section>
    <div class="two" style="margin-top:14px"><section class="box"><header><h3>Handshake</h3></header><div class="pad"><div class="row">${links('Handshake')}</div><ol class="how"><li>Sign in with your NetID as usual.</li><li>Open your saved jobs, your applications, or a search.</li><li>Drag over the jobs to select them, press Cmd C, then paste above.</li></ol></div>${mine('Handshake')}</section>
    <section class="box"><header><h3>LinkedIn</h3></header><div class="pad"><div class="row">${links('LinkedIn')}</div><p style="margin-top:14px"><b>Bring in your whole history</b></p><ol class="how"><li>On LinkedIn, go to Settings, Data privacy, <a href="https://www.linkedin.com/mypreferences/d/download-my-data" target="_blank" rel="noopener">Get a copy of your data</a>.</li><li>LinkedIn emails you when the file is ready.</li><li>Choose that file here. Only the job lists inside are read.</li></ol><button data-file style="margin-top:12px">Choose LinkedIn file</button><input id="exp" type="file" accept=".zip,.csv" hidden></div>${mine('LinkedIn')}</section></div>`;
}
const JOB = [[/linkedin\.com\/.*?jobs\/view\/(?:[^\/?#]*?-)?(\d{5,})/, 'LinkedIn', n => `https://www.linkedin.com/jobs/view/${n}/`], [/linkedin\.com\/.*?[?&]currentJobId=(\d{5,})/, 'LinkedIn', n => `https://www.linkedin.com/jobs/view/${n}/`],
  [/joinhandshake\.com\/(?:[\w-]+\/)*(?:jobs|job-search|postings)\/(\d{4,})/, 'Handshake', null]];
function jobLink(h) { if (/^\/jobs\/view\//.test(h)) h = 'https://www.linkedin.com' + h; else if (/^\/(jobs|job-search)\/\d/.test(h)) h = 'https://nyu.joinhandshake.com' + h; for (const [re, src, make] of JOB) { const m = re.exec(h); if (m) return {id: src + m[1], source: src, url: make ? make(m[1]) : h.replace(/[?#].*/, '')}; } return null; }
const NOISE = /^(save[d]?|promoted|sponsored|easy apply|apply( now| externally)?|viewed|verified|hide|dismiss.*|share|new|follow(ing)?|message|undo|·|•|\d+ (school )?alum.*|.*\balumni\b.*|be an early applicant|actively (recruiting|reviewing).*|(company )?logo.*|.* logo|view (job|details).*|see (all|more).*|over \d+ applicants|\d+\+? applicants?.*|\d+ connections?.*|(re)?posted .*|\d+ ?(m|h|d|w|mo|min|hour|day|week|month)s?( ago)?|\W*)$/i;
const JOBISH = /\b(intern(ship)?s?|co-?op|analyst|engineer(ing)?|developer|scientist|associate|assistant|fellow(ship)?|researcher|research|trainee|specialist|coordinator|program|manager|consultant|summer)\b/i;
const PLACE = /\b(remote|hybrid|on-?site)\b|, [A-Z]{2}\b|\b(new york|united states|new jersey)\b/i, META = /\$|\/hr\b|per hour|full-?time|part-?time|\bpaid\b|^internship$|^job$/i;
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function readDay(t, ahead) {
  let m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (20\d\d))?/i.exec(t), y, mo, d;
  if (m) { mo = MON.indexOf(m[1].toLowerCase()); d = +m[2]; y = +m[3]; } else if (m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t)) { mo = m[1] - 1; d = +m[2]; y = m[3] ? +m[3] + (m[3].length < 3 ? 2000 : 0) : 0; }
  else if (m = /\b(\d+) ?(h|hour|d|day|w|week|mo|month)s?\b ?ago/i.exec(t)) return plus(S.today, -m[1] * ({h: 0, d: 1, w: 7, m: 30}[m[2][0].toLowerCase()]));
  else return '';
  if (mo > 11 || d < 1 || d > 31) return '';
  if (!y) { y = +S.today.slice(0, 4); const at = iso(new Date(y, mo, d, 12)); if (ahead && gap(at) < -30) y++; if (!ahead && gap(at) > 0) y--; }
  return iso(new Date(y, mo, d, 12));
}
function linesOf(html, text) {   // every visible line, with the job it links to and whether it links to an employer
  if (!html) return text.split(/\n/).map(t => ({t: t.replace(/\s+/g, ' ').trim(), job: jobLink(t)})).filter(l => l.t);
  const out = [], BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|TR|TD|TABLE|SECTION|ARTICLE|BR|HEADER|FOOTER|MAIN|A|BUTTON|DD|DT)$/; let now = {t: '', job: null, emp: false};
  const flush = () => { const t = now.t.replace(/\s+/g, ' ').trim(); if (t) out.push({...now, t}); now = {t: '', job: null, emp: false}; };
  (function walk(n, job, emp) {
    if (n.nodeType === 3) { now.t += n.data; now.job = now.job || job; now.emp = now.emp || emp; return; }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|SVG|NOSCRIPT|TEMPLATE)$/i.test(n.tagName)) return;
    if (n.tagName === 'A') { const h = n.getAttribute('href') || ''; job = jobLink(h) || job; emp = /\/(company|employers?|e)\//.test(h) || emp; if (job && !n.textContent.trim() && n.getAttribute('aria-label')) { flush(); now = {t: n.getAttribute('aria-label').replace(/^view /i, ''), job, emp: false}; flush(); } }
    const b = BLOCK.test(n.tagName); if (b) flush(); n.childNodes.forEach(c => walk(c, job, emp)); if (b) flush();
  })(new DOMParser().parseFromString(html, 'text/html').body, null, false);
  flush(); return out;
}
function details(lines, id) {
  const uniq = [], seen = new Set(); let stage = 'shortlist', date = '', due = '', place = '';
  for (const l of lines) {
    const t = l.t.replace(/ with verification$/i, '');
    if (/^(you )?(applied|application submitted|submitted)\b/i.test(t) || /^application (viewed|status)/i.test(t) || /^(pending|reviewed|under review)$/i.test(t)) { if (stage === 'shortlist') stage = 'applied'; date = date || readDay(t); continue; }
    if (/^(declined|not selected|no longer under consideration)/i.test(t)) { stage = 'rejected'; continue; }
    const m = /(?:apply by|deadline|applications? closes?|closes|expires?|due)(?: on)?:? *(.*)/i.exec(t); if (m && readDay(m[1], true)) { due = readDay(m[1], true); continue; }
    if (NOISE.test(t) || seen.has(t.toLowerCase())) continue; seen.add(t.toLowerCase()); uniq.push({...l, t});
  }
  const short = uniq.filter(l => l.t.length < 110 && !META.test(l.t)), isPlace = l => PLACE.test(l.t.split(/ [·•] /)[0]) && !JOBISH.test(l.t);
  const ti = short.find(l => id && l.job?.id === id && JOBISH.test(l.t) && !l.emp) || short.find(l => JOBISH.test(l.t) && !l.emp) || short.find(l => id && l.job?.id === id && !l.emp && !isPlace(l)) || short[0], k = short.indexOf(ti);
  const near = [short[k + 1], short[k - 1], short[k + 2]], hs = lines.some(l => l.job?.source === 'Handshake') || /handshake/i.test(lines.map(l => l.t).join(' '));
  if (hs) near.unshift(short[k - 1]);
  const co = short.find(l => l.emp && l !== ti) || near.find(l => l && l !== ti && !isPlace(l));
  place = short.find(l => l !== ti && l !== co && isPlace(l))?.t || '';
  let company = co?.t || '', title = ti?.t || ''; const m = /^(.*?) [·•] (.*)$/.exec(company); if (m) { company = m[1]; place = place || m[2]; }
  return {company, title, location: place.split(/ [·•] /)[0], stage, date, due};
}
function readPaste(html, text) {
  const lines = linesOf(html, text), marks = [], first = {};
  lines.forEach((l, i) => { if (l.job && !(l.job.id in first)) { first[l.job.id] = i; marks.push(l.job); } });
  if (!marks.length) return lines.some(l => JOBISH.test(l.t)) ? [{...details(lines, ''), url: '', source: /handshake/i.test(text) ? 'Handshake' : /linkedin/i.test(text) ? 'LinkedIn' : ''}] : [];
  // A company name can sit just above its job link, so give each job the unlinked employer lines right before it.
  const from = marks.map((m, i) => { let s = first[m.id]; const low = i ? first[marks[i - 1].id] + 1 : 0; for (let n = 0; n < 3 && s - 1 >= low; n++) { const p = lines[s - 1]; if (p.job || NOISE.test(p.t) && !p.emp || META.test(p.t) || PLACE.test(p.t) || /^(applied|pending|apply by|deadline|submitted)/i.test(p.t)) break; if (p.emp || m.source === 'Handshake' && !JOBISH.test(p.t)) { s--; if (p.emp) break; } else break; } return s; });
  return marks.map((m, i) => ({...details(lines.slice(from[i], from[i + 1] ?? lines.length).filter(l => !l.job || l.job.id === m.id), m.id), url: m.url, source: m.source}));
}
let incoming = [];
const known = x => S.roles.find(r => x.url && (r.url === x.url || r.origin === x.url) || r.company.toLowerCase() === x.company.toLowerCase() && r.title.toLowerCase() === x.title.toLowerCase());
function check(rows, from) {
  if (!rows.length) return toast('No jobs found in that. Select the job\'s title and company, copy, and try again.');
  incoming = rows; const old = rows.filter(x => x.date && gap(x.date) < -180).length;
  show(`Check ${pl(rows.length, 'job')}`, `${from} Fix anything that looks off. Nothing is saved until you press Add.${old ? ` ${pl(old, 'application')} from more than six months ago ${old === 1 ? 'is' : 'are'} left unticked.` : ''}`,
    `${rows.length > 1 ? '<div class="row" style="padding:8px 0"><span class="dim">Mark them all as</span><button data-all="shortlist">To apply</button><button data-all="applied">Applied</button></div>' : ''}${rows.map((x, i) => { const k = known(x), done = k && (x.stage === 'shortlist' ? !['new', 'skipped', 'closed'].includes(k.stage) : ['applied', 'interview', 'offer', 'rejected'].includes(k.stage)); return `<div class="imp" data-i="${i}"><input type="checkbox" class="ix" aria-label="Add ${esc(x.company)}" ${done || x.date && gap(x.date) < -180 ? '' : 'checked'}><div class="ig"><input class="ic" aria-label="Company" placeholder="Company" value="${esc(x.company)}"><input class="it" aria-label="Role" placeholder="Role" value="${esc(x.title)}"><select class="is" aria-label="Stage">${[['shortlist', 'To apply'], ['applied', 'Applied'], ['interview', 'Interview'], ['rejected', 'Not moving forward']].map(([v, t]) => `<option value="${v}" ${v === x.stage ? 'selected' : ''}>${t}</option>`).join('')}</select>${x.url ? '' : '<input class="iu" type="url" aria-label="Link" placeholder="Link to the posting (optional)">'}<p class="dim sm">${[x.source, esc(x.location), x.date && 'sent ' + noon(x.date).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}), x.due && 'closes ' + day(x.due), k && `<span class="amber">${done ? 'already in your list' : 'in your list as ' + NAMES[k.stage]}</span>`].filter(Boolean).join(' · ')} <button class="link" data-swap>Swap company and role</button></p></div></div>`; }).join('')}`,
    '<span id="icnt"></span><button data-x>Cancel</button><button class="go" id="bg" data-bringgo>Add</button>');
  countIn();
}
const chosen = () => $$('.imp').filter(x => x.querySelector('.ix').checked);
function countIn() { const n = chosen().length, bad = chosen().filter(x => !x.querySelector('.ic').value.trim() || !x.querySelector('.it').value.trim()).length; if (!$('#bg')) return; $('#bg').disabled = !n || bad > 0; $('#bg').textContent = n ? `Add ${pl(n, 'job')}` : 'Add'; $('#icnt').textContent = bad ? `${pl(bad, 'job')} still ${bad === 1 ? 'needs' : 'need'} a company and a role` : ''; }
async function bringIn() {
  const items = chosen().map(x => { const v = c => x.querySelector(c)?.value.trim() || '', o = incoming[x.dataset.i]; return {...o, company: v('.ic'), title: v('.it'), stage: v('.is'), url: o.url || v('.iu')}; });
  if (await api('bring', {items})) { $('#dlg').close(); redraw(); toast(`Added ${pl(items.length, 'job')}`); }
}
const b64 = f => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.readAsDataURL(f); });
async function readFile(f) {
  if (!f) return; if (f.size > 8e7) return toast('That file is too big. Open the zip and choose Job Applications.csv instead.');
  const data = await b64(f);
  try { const r = await fetch('/api/read', {method: 'POST', headers: {'X-Token': T, 'Content-Type': 'application/json'}, body: JSON.stringify({name: f.name, data})}), d = await r.json(); if (!r.ok) return toast(d.error); d.rows.length ? check(d.rows, 'From your LinkedIn file.') : toast('No job lists in that file. Ask LinkedIn for the full archive, which includes them.'); } catch (e) { toast('Couldn\'t read that file'); }
}
document.addEventListener('paste', e => {
  const t = e.target, box = t.closest?.('#paste'); if (tab !== 'sites' || $('#dlg').open || !box && /INPUT|TEXTAREA/.test(t.tagName)) return;
  e.preventDefault(); const text = e.clipboardData.getData('text/plain').trim(), html = e.clipboardData.getData('text/html'), one = /^https?:\/\/\S+$/.test(text) && text;
  if (one) { add(); const j = jobLink(one); $('#aUrl').value = j ? j.url : one; $('#aCo').focus(); return; }
  const got = readPaste(html, text); check(got, got.length === 1 && !got[0].url ? 'No job links came with that, so it was read as one job.' : '');
});

/* ---------- apply ---------- */
const byHand = (r, off, c = '') => r.board || r.url.startsWith('added:') ? `<button class="${c}" data-relink="${esc(r.url)}">Add company form</button>` : `<button class="${c}" data-with="${esc(r.url)}" ${off}>Fill it with me</button>`;
function mini(r, extra) {
  return `<article class="card" data-role="${esc(r.url)}"><h4>${esc(r.company)}</h4><p>${esc(r.title)}</p>${r.why ? `<p class="dim">${esc(r.why)}</p>` : ''}${r.asks ? `<p class="dim">${pl(r.asks, 'question')} left</p>` : ''}${extra ? `<div class="row">${extra}</div>` : ''}</article>`;
}
function apply() {
  const off = S.run.kind ? 'disabled' : '', L = [
    ['open', 'Fill in', 'The bot opens these forms and fills in what it knows.', n => `<button class="go" data-run="fill" ${off}>Fill in ${pl(n, 'form')}</button>`, () => ''],
    ['questions', 'Answer', 'The form asked something the bot doesn\'t know.', () => '<button class="go" data-ask>Answer questions</button>', r => `<button data-ask="${esc(r.url)}">Answer</button>`],
    ['ready', 'Send', 'Filled in. Look at each one before it goes.', () => `<button class="go" data-review ${off}>Review and send</button>`, r => `<button data-pic="${esc(r.url)}">See form</button>`],
    ['yours', 'Finish yourself', 'These sites need you to sign in or press Submit.', () => '', r => `${byHand(r, off)}<button data-move="applied" data-u="${esc(r.url)}">Applied</button>`]];
  const n = of('shortlist').length;
  return `<div class="head"><div><h2>${n ? pl(n, 'role') + ' on your shortlist' : 'Your shortlist is empty'}</h2><p class="lead">${n ? `Work from left to right. The bot has sent ${S.sent_today} of ${S.limit} allowed today.` : 'Pick some roles in Discover first, and the bot gets to work on them here.'}</p></div>${n ? '' : '<button class="go" data-tab="discover">Pick roles</button>'}</div>
    <div class="lanes">${L.map(([k, t, d, b, x]) => {const l = at(k).sort((a, b) => b.score - a.score); return `<section class="lane"><header><h3>${t}</h3><b>${l.length}</b></header><p>${d}</p>${l.length ? b(l.length) : ''}${l.map(r => mini(r, x(r))).join('')}</section>`}).join('')}</div>`;
}

/* ---------- applications ---------- */
const FILTERS = [['active', 'Active'], ['shortlist', 'To apply'], ['applied', 'Applied'], ['interview', 'Interview'], ['all', 'All']];
function pool() {
  const f = find.toLowerCase(), hit = r => !f || (r.company + ' ' + r.title).toLowerCase().includes(f);
  const l = f || filter === 'all' ? S.roles : filter === 'active' ? active() : filter === 'applied' ? of('applied', 'unsure') : of(filter);
  return l.filter(hit).sort((a, b) => ORDER[a.stage] - ORDER[b.stage] || b.score - a.score);
}
function tasksOf(r) {
  const l = S.todos.filter(t => t.url === r.url), u = esc(r.url);
  return `<section class="box"><header><h3>Tasks</h3>${['interview', 'applied'].includes(r.stage) ? `<button data-prep="${u}">Add interview prep</button>` : ''}</header>${l.map(taskRow).join('')}<form class="pad row" data-newtask="${u}" style="flex-wrap:nowrap"><input id="nt" aria-label="New task" placeholder="Add a task for ${esc(r.company)}"><button>Add</button></form></section>`;
}
const taskRow = t => `<div class="li"><button class="tick ${t.done ? 'on' : ''}" data-tick="${t.id}" aria-label="${t.done ? 'Not done' : 'Done'}: ${esc(t.text)}"></button><span class="g" style="white-space:normal;${t.done ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(t.text)}</span>${t.done ? '' : t.day === S.today ? '<span class="amber sm">today</span>' : `<button class="link" data-today="${t.id}">Do today</button>`}<button class="link" data-drop="${t.id}" aria-label="Remove: ${esc(t.text)}">Remove</button></div>`;
function detail(r) {
  const u = esc(r.url), off = S.run.kind ? 'disabled' : '', ago = r.applied_on ? -gap(r.applied_on) : 0;
  const act = r.stage === 'new' ? `<button class="go" data-move="shortlist" data-u="${u}">Shortlist</button><button data-move="skipped" data-u="${u}">Skip</button>` : r.stage === 'unsure' ? `<button class="go" data-move="applied" data-u="${u}">It was sent</button><button data-move="shortlist" data-u="${u}">It wasn't sent</button>`
    : r.lane === 'questions' ? `<button class="go" data-ask="${u}">Answer questions</button>` : r.lane === 'ready' ? `<button class="go" data-review ${off}>Review and send</button>` : r.lane === 'yours' ? `${byHand(r, off, 'go')}<button data-move="applied" data-u="${u}">I've applied</button>` : r.lane === 'open' ? `<button class="go" data-run="fill" data-url="${u}" ${off}>Fill in this form</button>` : r.stage === 'applied' ? `<button class="go" data-move="interview" data-u="${u}">Got an interview</button><button data-mail="${u}">Write a follow-up</button>` : r.stage === 'interview' ? `<button class="go" data-move="offer" data-u="${u}">Got an offer</button><button data-mail="${u}">Write a thank-you</button>` : '';
  return `<div class="stack"><div><h2 class="big">${esc(r.company)}</h2><p style="font-size:17px">${esc(r.title)}</p><p class="dim">${esc(r.location)}${r.source ? (r.location ? ' · ' : '') + 'from ' + r.source : ''}${r.notes ? ' · ' + esc(r.notes) : ''}${ago ? ` · sent ${pl(ago, 'day')} ago` : ''}</p>${r.why ? `<p class="amber" style="margin-top:6px">${esc(r.why)}</p>` : ''}</div>
    <div class="row">${act}${/^https?:/.test(r.origin || r.link || r.url) ? `<a class="btn" href="${web(r.origin || r.link || r.url)}" target="_blank" rel="noopener">Open posting</a>` : ''}${r.before || r.after ? `<button data-pic="${u}">See the form</button>` : ''}</div>
    <section class="box"><header><h3>Journey</h3></header>${journey(r)}</section>${tasksOf(r)}
    <section class="box"><header><h3>Notes on this role</h3></header><div class="pad"><textarea id="pMemo" aria-label="Notes on this role" placeholder="Who you spoke to, what they asked, what to prepare">${esc(r.memo)}</textarea></div></section></div>`;
}
function roles() {
  const top = `<div class="head"><div>${view === 'board' ? '<p class="lead">Drag a card when something changes.</p>' : seg('filter', find ? '' : filter, FILTERS)}</div><div class="row">${seg('view', view, [['list', 'List'], ['board', 'Board']])}<input id="find" type="search" style="width:210px" placeholder="Search company or role" aria-label="Search company or role" value="${esc(find)}"></div></div>`;
  if (view === 'board') { const f = find.toLowerCase(); return top + `<div class="board">${COLS.map(([k, t]) => { const l = (k === 'applied' ? of('applied', 'unsure') : of(k)).filter(r => !f || (r.company + ' ' + r.title).toLowerCase().includes(f)).sort((a, b) => (b.applied_on > a.applied_on) - (b.applied_on < a.applied_on) || b.score - a.score);
    return `<section class="col ${k}" data-col="${k}" aria-label="${t}"><header>${dot(k)}<h3>${t}</h3><b>${l.length}</b></header>${l.map(r => `<article class="card" draggable="true" data-role="${esc(r.url)}" data-u="${esc(r.url)}"><h4>${esc(r.company)}</h4><p>${esc(r.title)}</p>${r.stage === 'unsure' ? '<p class="amber">Not confirmed</p>' : r.applied_on ? `<p class="dim">Sent ${day(r.applied_on)}</p>` : ''}${r.due ? `<p class="${heat(r.due)}">${esc(r.due_what || 'Reminder')} ${day(r.due)}</p>` : ''}</article>`).join('')}</section>`; }).join('')}</div>`; }
  const l = pool(); if (!l.some(r => r.url === cur)) cur = l[0]?.url || '';
  return top + `<div class="split"><section class="box list"><header><h3>${pl(l.length, 'role')}</h3><button data-add>Add</button></header><ul>${l.slice(0, 80).map(r => `<li><button class="r" data-role="${esc(r.url)}" ${r.url === cur ? 'aria-current="true"' : ''}>${dot(r.stage)}<span>${esc(r.company)}<small>${esc(r.title)}</small><small>${NAMES[r.stage]}${r.applied_on ? (r.stage === 'unsure' ? ', tried ' : ', sent ') + day(r.applied_on) : ''}</small></span></button></li>`).join('')}</ul>${l.length > 80 ? `<p class="pad dim">Search to see the other ${l.length - 80}.</p>` : l.length ? '' : '<p class="pad dim">Nothing here yet.</p>'}</section>${cur ? detail(role(cur)) : ''}</div>`;
}
function roleRail() {
  const r = role(cur); if (!r || view === 'board') return '';
  const st = Object.keys(NAMES).filter(s => !['unsure', 'closed'].includes(s) || s === r.stage), same = S.roles.filter(x => x.company === r.company && x.url !== r.url);
  return `<section><h3>Properties</h3><label class="lab" for="pStage">Stage</label><select id="pStage">${st.map(s => `<option value="${s}" ${s === r.stage ? 'selected' : ''}>${NAMES[s]}</option>`).join('')}</select><label class="lab" for="pRes" style="margin-top:12px">Resume</label><select id="pRes">${S.resumes.map(k => `<option value="${k.key}" ${k.key === r.resume ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select><div class="row sp"><a class="link" style="padding:6px 0" href="/resume/${esc(r.resume)}" target="_blank" rel="noopener">View</a><button class="link" data-cv="${esc(r.url)}">Use another file</button></div></section>
    <section><h3>Reminder</h3><input id="pWhat" aria-label="What to remember" value="${esc(r.due_what)}" placeholder="Interview, online test, follow up" list="whats"><datalist id="whats"><option>Interview<option>Online test<option>Follow up<option>Closes</datalist><input id="pDue" aria-label="Date" type="date" value="${esc(r.due)}" style="margin-top:8px">${r.due ? `<div class="row sp" style="margin-top:8px"><span class="${heat(r.due)}">${when(r.due)}</span><button data-did="${esc(r.url)}">Done</button></div>` : ''}</section>
    ${same.length ? `<section><h3>Also at ${esc(r.company)}</h3>${same.slice(0, 5).map(x => `<div class="kv"><button class="name" data-role="${esc(x.url)}">${esc(x.title)}</button></div>`).join('')}</section>` : ''}
    <section><h3>History</h3>${r.log.slice(0, 14).map(l => `<div style="padding:5px 0">${esc(l.what)}<br><span class="dim sm">${day(l.at)}, ${esc(l.at.slice(11))}</span></div>`).join('') || '<p class="dim">Nothing yet</p>'}</section>`;
}

/* ---------- calendar ---------- */
function calendar() {
  if (!month) month = S.today.slice(0, 7); const first = monday(month + '-01'), M = noon(month + '-01');
  const ev = {}, put = (d, h) => (ev[d] = ev[d] || []).push(h);
  dues().forEach(r => put(r.due, `<button class="ev ${r.stage}" draggable="true" data-due="${esc(r.url)}" data-role="${esc(r.url)}" title="${esc(r.due_what + ': ' + r.company)}">${esc(r.due_what || 'Reminder')}: ${esc(r.company)}</button>`));
  S.todos.filter(t => t.day && !t.done).forEach(t => put(t.day, `<button class="ev" draggable="true" data-duetask="${t.id}" data-todo title="${esc(t.text)}">${esc(t.text)}</button>`));
  sent().forEach(r => put(r.applied_on, `<button class="ev applied past" data-role="${esc(r.url)}" title="${esc('Sent: ' + r.company)}">Sent: ${esc(r.company)}</button>`));
  const days = [...Array(42)].map((_, i) => plus(first, i)), rows = days[35].slice(0, 7) === month ? 42 : 35;
  return `<div class="head"><div><h2>${M.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</h2><p class="lead">Drag a reminder or task to another day to move it.</p></div><div class="row"><button data-month="-1">Previous</button><button data-month="0">Today</button><button data-month="1">Next</button></div></div>
    <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<b>${d}</b>`).join('')}${days.slice(0, rows).map(d => { const l = ev[d] || []; return `<div class="day ${d.slice(0, 7) === month ? '' : 'out'} ${d === S.today ? 'now' : ''}" data-day="${d}"><span>${+d.slice(8)}</span>${l.slice(0, 4).join('')}${l.length > 4 ? `<p class="dim sm">${l.length - 4} more</p>` : ''}</div>`; }).join('')}</div>`;
}

/* ---------- reports ---------- */
const kind = t => /\bai\b|machine learning|\bml\b|agent|llm/i.test(t) ? 'AI and ML' : /data|analy|insight/i.test(t) ? 'Data and analytics' : /software|develop|engineer/i.test(t) ? 'Software' : 'Other';
function reports() {
  const s = sent(), iv = S.roles.filter(r => ['interview', 'offer'].includes(r.stage)).length, quiet = of('applied').filter(r => gap(r.applied_on) <= -10).sort((a, b) => a.applied_on < b.applied_on ? -1 : 1);
  const w = [...Array(8)].map((_, i) => { const d = plus(monday(S.today), (i - 7) * 7), e = plus(d, 7); return [i === 7 ? 'This week' : day(d), s.filter(r => r.applied_on >= d && r.applied_on < e).length]; }), m = Math.max(4, ...w.map(x => x[1]));
  const f = [['new', 'Found', S.roles.length], ['shortlist', 'Shortlisted', of('shortlist', 'unsure').length + s.length], ['applied', 'Applied', s.length], ['interview', 'Interview', iv], ['offer', 'Offer', of('offer').length]], kinds = {};
  s.forEach(r => { const k = kinds[kind(r.title)] = kinds[kind(r.title)] || [0, 0]; k[0]++; if (['interview', 'offer'].includes(r.stage)) k[1]++; }); const km = Math.max(1, ...Object.values(kinds).map(k => k[0]));
  const tile = (t, v, d) => `<div class="box pad"><span class="dim">${t}</span><b>${v}</b><span class="dim sm">${d}</span></div>`;
  return `<div class="head"><div><h2>Reports</h2><p class="lead">What you've sent and what came back.</p></div><button data-export>Save as a spreadsheet</button></div><div class="tiles">${tile('Sent', s.length, `${thisWeek()} this week`)}${tile('Waiting for a reply', of('applied').length, quiet.length ? `${quiet.length} quiet for 10 days or more` : 'All recent')}${tile('Interviews', iv, s.length ? Math.round(iv / s.length * 100) + '% of what you sent' : 'None yet')}${tile('Offers', of('offer').length, of('offer').length ? 'Well done' : 'None yet')}</div>
    <section class="box" style="margin:12px 0"><header><h3>Applications sent each week</h3></header><div class="pad"><div class="bars">${w.map(x => `<div>${x[1] || ''}<i style="height:${x[1] / m * 130}px"></i>${x[0]}</div>`).join('')}</div></div></section>
    <div class="two"><section class="box"><header><h3>How far roles get</h3></header><div class="pad">${f.map(x => `<div class="hb ${x[0]}"><span>${x[1]}</span><i style="width:${x[2] / Math.max(1, f[0][2]) * 100}%"></i><b>${x[2]}</b></div>`).join('')}</div></section><section class="box"><header><h3>What you apply for</h3></header><div class="pad">${Object.entries(kinds).sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => `<div class="hb"><span>${k}</span><i style="width:${v[0] / km * 100}%"></i><b>${v[0]}</b></div>`).join('') || '<p class="dim">Nothing sent yet.</p>'}</div></section></div>
    <section class="box" style="margin-top:12px"><header><h3>Time to follow up</h3><span class="dim">Sent 10 days ago or more</span></header>${quiet.map(r => `<div class="li"><span class="w dim">${pl(-gap(r.applied_on), 'day')}</span><button class="name g" data-role="${esc(r.url)}">${esc(r.company)}: ${esc(r.title)}</button><button data-mail="${esc(r.url)}">Write a follow-up</button></div>`).join('') || '<p class="pad dim">No one yet. Companies show up here once they\'ve been quiet for 10 days.</p>'}</section>`;
}
function exportCsv() {
  const h = ['Company', 'Role', 'Location', 'Stage', 'Applied on', 'Reminder', 'Date', 'Notes', 'Link'], c = v => { v = String(v ?? ''); return '"' + (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; };
  const t = [h, ...S.roles.filter(r => !['new', 'skipped', 'closed'].includes(r.stage)).map(r => [r.company, r.title, r.location, NAMES[r.stage], r.applied_on, r.due_what, r.due, r.memo, r.link || r.url])].map(r => r.map(c).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], {type: 'text/csv'})); a.download = `applications-${S.today}.csv`; a.click(); toast('Saved to your Downloads folder');
}

/* ---------- settings ---------- */
function settings() {
  const p = S.profile, l = S.look, now = THEMES[l.theme] ? l.theme : 'night', L = {linkedin: 'LinkedIn link', github: 'GitHub link', website: 'Website (optional)', phone: 'Phone', city: 'City'};
  return `<div style="max-width:900px"><section class="box"><header><h3>Theme</h3></header><div class="pad"><div class="themes">${Object.entries(THEMES).map(([k, t]) => { const c = palette(t[1], t[2]); return `<button data-theme="${k}" aria-pressed="${k === now}"><span class="prev" style="background:${c.base};--a:${c.acc}"><i style="background:${c.line};border-radius:3px;height:8px"></i><u style="background:${c.card};border:1px solid ${c.line}"></u></span>${t[0]}</button>`; }).join('')}</div><div class="row" style="margin-top:14px"><label for="accent">Your own accent colour</label><input id="accent" type="color" style="width:56px;padding:3px" value="${l.accent || THEMES[now][2]}">${l.accent ? '<button class="link" data-noaccent>Use the theme\'s colour</button>' : ''}</div></div></section>
    <section class="box" style="margin-top:14px"><header><h3>Your details</h3><button data-answers>My saved answers (${S.questions.filter(q => q.answer).length})</button></header><div class="pad"><p class="dim">The bot types these into forms.</p>${Object.keys(L).map(k => `<div class="f"><label for="m_${k}">${L[k]}</label><input id="m_${k}" value="${esc(p[k])}"></div>`).join('')}
    <div class="f"><label for="m_needs_sponsorship">Do you need visa sponsorship, now or later?</label><select id="m_needs_sponsorship">${['', 'Yes', 'No'].map(v => `<option value="${v}" ${p.needs_sponsorship === v ? 'selected' : ''}>${v || 'Choose one'}</option>`).join('')}</select></div><div class="f"><label for="m_weekly_goal">Weekly application goal</label><input id="m_weekly_goal" type="number" min="1" max="50" value="${esc(p.weekly_goal)}"></div><div class="row" style="margin-top:18px"><button class="go" data-save>Save details</button></div></div></section>
    <section class="box" style="margin-top:14px"><header><h3>Resumes</h3><button data-cv="">Add a resume</button></header>${S.resumes.map(k => { const n = S.roles.filter(r => r.resume === k.key && r.stage === 'shortlist').length; return `<div class="li"><span class="g wrap"><b>${esc(k.name)}</b><small>${esc(k.file)}</small></span><span class="dim sm">${n ? pl(n, 'role') + ' to apply' : ''}</span><a class="btn" href="/resume/${esc(k.key)}" target="_blank" rel="noopener">View</a></div>`; }).join('')}</section>
    <section class="box" style="margin-top:14px"><header><h3>Shortcuts</h3></header><div class="pad">${[['Search and jump anywhere', 'Cmd K'], ['Today\'s to-do', 'Shift T'], ['Notes', 'Shift N'], ['Go to a screen', '1 to 8'], ['Skip or shortlist in Discover', 'Left and right arrows']].map(x => `<div class="kv"><span>${x[0]}</span><kbd>${x[1]}</kbd></div>`).join('')}</div></section><div class="row" style="margin-top:18px"><button data-quit>Quit Internship HQ</button></div></div>`;
}

/* ---------- dialogs ---------- */
function show(title, sub, body, foot) {
  const d = $('#dlg'); d.className = '';
  d.innerHTML = `<div class="dh"><div><h2 id="dt">${title}</h2>${sub ? `<p class="dim">${sub}</p>` : ''}</div><button data-x>Close</button></div><div class="db">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}`;
  if (!d.open) d.showModal(); d.scrollTop = 0;
}
function question(q, i) {
  const auth = /authori[sz]ed|eligible to work|legally/i.test(q.question), id = 'q' + i, v = q.answer, o = q.options, have = v.split(' | ');
  const tip = q.rejected && q.waiting ? `This form didn't accept "${esc(q.rejected)}". ${o.length ? 'Pick one of its choices.' : 'Try wording it differently.'}` : auth ? 'Read the exact wording. If you\'re unsure how to answer on a student visa, leave it blank and ask your international student office.' : '';
  const box = o.length ? `<div class="chips">${o.map(x => `<label><input type="${q.many ? 'checkbox' : 'radio'}" name="${id}" value="${esc(x)}" ${(q.many ? have.includes(x) : x === v) ? 'checked' : ''}><span>${esc(x)}</span></label>`).join('')}</div>` : q.long ? `<textarea id="${id}">${esc(v)}</textarea>` : `<input id="${id}" value="${esc(v)}">`;
  return `<div class="q" data-k="${esc(q.key)}">${o.length ? `<fieldset><legend>${esc(q.question)}</legend>` : `<label for="${id}">${esc(q.question)}</label>`}<small>${q.only ? 'Only for ' + esc(q.company) : 'Used on every form that asks this in the same words'}${q.unlocks.length ? '. Needed for ' + esc(q.unlocks.slice(0, 3).join(', ')) + (q.unlocks.length > 3 ? ` and ${q.unlocks.length - 3} more` : '') : ''} · <a href="${web(q.url)}" target="_blank" rel="noopener">See the form</a></small>${tip ? `<small class="tip">${tip}</small>` : ''}${box}${o.length ? '</fieldset>' : ''}<p class="saved" role="status"></p></div>`;
}
function ask(url) {
  let l = asks(); const r = url && role(url);
  if (r) { const m = l.filter(q => q.unlocks.includes(r.company)); if (m.length) l = m; }
  l.sort((a, b) => b.unlocks.length - a.unlocks.length);
  show(l.length ? pl(l.length, 'question') + ' to answer' : 'No questions waiting', 'These go on real applications, so answer truthfully. Each answer saves by itself. Leave blank any you\'d rather do yourself.', l.map(question).join(''), `<span>When you're done, let the bot fill the forms in again.</span><button class="go" data-run="fill" ${S.run.kind ? 'disabled' : ''}>Fill in forms</button>`);
}
function mine() {
  show('My saved answers', 'Change one and the bot uses the new version from now on.', S.questions.filter(q => q.answer).map(question).join('') || '<p class="q">No answers saved yet.</p>');
}
function review() {
  const used = {}; of('applied', 'unsure', 'interview').forEach(r => used[r.company] = (used[r.company] || 0) + 1);
  let left = S.limit - S.sent_today;
  const rows = at('ready').sort((a, b) => b.score - a.score).map((r, i) => {
    const over = (used[r.company] || 0) >= S.per_company, on = !over && left > 0;
    if (on) { left--; used[r.company] = (used[r.company] || 0) + 1; }
    return `<div class="pick"><input type="checkbox" id="p${i}" value="${esc(r.url)}" ${on ? 'checked' : ''}><label for="p${i}"><strong>${esc(r.company)}</strong><br>${esc(r.title)}${over ? `<br><span class="sm dim">You already have ${S.per_company} with this company</span>` : ''}</label><button data-pic="${esc(r.url)}">See form</button></div>`;
  }).join('');
  show('Choose what to send', 'Stay nearby. Some companies email you a security code to type in, and the app will tell you when.', rows || '<p class="q">Nothing is ready yet.</p>', '<span id="cnt"></span><button data-x>Cancel</button><button class="go" id="send">Send</button>'); count();
}
const picked = () => [...document.querySelectorAll('.pick input:checked')].map(x => x.value);
function count() { const b = $('#send'), n = picked().length; if (!b) return; b.disabled = !n; b.textContent = n ? `Send ${pl(n, 'application')}` : 'Send'; const room = S.limit - S.sent_today; $('#cnt').textContent = n > room ? `Only ${room} more can go out today.` : 'A sent application can\'t be taken back.'; }
function pic(url) {
  const r = role(url), sent = ['unsure', 'applied', 'interview', 'offer', 'rejected'].includes(r.stage) && r.after, f = sent ? r.after : r.before || r.after;
  show(esc(r.company), sent ? 'What the page showed after Submit was pressed' : 'The form as the bot filled it in', f ? `<img src="/pictures/${encodeURIComponent(f)}" alt="Picture of the form for ${esc(r.company)}">` : '<p class="q">There\'s no picture for this one.</p>',
    r.stage === 'unsure' ? `<button data-move="shortlist" data-u="${esc(url)}">It wasn't sent</button><button class="go" data-move="applied" data-u="${esc(url)}">It was sent</button>` : r.lane === 'ready' ? '<button data-review>Back to the send list</button>' : '');
}
function add() {
  show('Add a role', 'Paste the link and it joins your shortlist.', '<div class="f"><label for="aUrl">Link to the posting</label><input id="aUrl" type="url" placeholder="https://"></div><div class="f"><label for="aCo">Company</label><input id="aCo"></div><div class="f"><label for="aTi">Role</label><input id="aTi"></div><div class="f"><label for="aLo">Location (optional)</label><input id="aLo"></div>', '<button data-x>Cancel</button><button class="go" data-addgo>Add to shortlist</button>');
}

/* ---------- windows ---------- */
function todo() {
  const l = todoNow().sort((a, b) => !!a.done - !!b.done);
  show('Today\'s to-do', noon(S.today).toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'}), `<form class="row" data-newtoday style="flex-wrap:nowrap;margin:10px 0 6px"><input id="nd" aria-label="New task for today" placeholder="What do you want to get done today?"><button class="go">Add</button></form>${l.map(t => taskRow(t).replace('<span class="amber sm">today</span>', '').replace(/<button class="link" data-today[^>]*>[^<]*<\/button>/, `<span class="dim sm">from ${day(t.day)}</span>`)).join('') || '<p class="dim pad">Nothing on the list. Unfinished tasks carry over by themselves.</p>'}`);
  $('#dlg').dataset.kind = 'todo'; $('#nd').focus();
}
function mail(url) {
  const r = role(url), thanks = r.stage === 'interview', sub = thanks ? `Thank you: ${r.title}` : `Following up on my application: ${r.title}`;
  const body = thanks ? `Hi [name],\n\nThank you for taking the time to talk with me about the ${r.title} role. I enjoyed hearing about [something specific you discussed], and it made me more interested in the work.\n\nIf anything else would help you decide, I'm happy to send it over.\n\nBest,\n${S.fullname}`
    : `Hi [name],\n\nI applied for the ${r.title} role on ${noon(r.applied_on || S.today).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'})} and wanted to check in, since I know applications pile up. I'm still very interested, especially in [one thing from the posting].\n\nIs there a timeline for next steps, or anything I can add that would help?\n\nThank you,\n${S.fullname}`;
  show(thanks ? 'Thank-you note' : 'Follow-up email', `For ${esc(r.company)}. Fill in the parts in brackets before you send it.`, `<div class="f" style="max-width:none"><label for="mSub">Subject</label><input id="mSub" value="${esc(sub)}"></div><div class="f" style="max-width:none"><label for="mBody">Message</label><textarea id="mBody" style="min-height:270px">${esc(body)}</textarea></div>`, `<span>The app doesn't send email.</span><button class="go" data-copy>Copy message</button>`);
}
let picks = [], pi = 0;
function command() {
  const d = $('#dlg'); d.className = 'top cmd'; d.dataset.kind = 'cmd'; d.innerHTML = '<h2 id="dt" hidden>Search</h2><input id="cq" placeholder="Search roles, screens and actions" aria-label="Search roles, screens and actions" autocomplete="off"><ul id="cl"></ul>'; if (!d.open) d.showModal(); hunt(''); $('#cq').focus();
}
function hunt(q) {
  q = q.trim().toLowerCase(); const A = [...PAGES.map(([k, t]) => [t, 'Screen', () => go(k), I[k]]), ['Today\'s to-do', 'Shift T', todo, I.todo], ['Notes', 'Shift N', () => notes(true), I.notes], ['Find new roles', 'Bot', () => api('run', {kind: 'find'}), I.find], ['Fill in forms', 'Bot', () => api('run', {kind: 'fill'}), I.apply], ['Add a role by link', 'Action', add, I.plus], ['My saved answers', 'Action', mine, I.notes]];
  const R = q ? S.roles.filter(r => (r.company + ' ' + r.title).toLowerCase().includes(q)).sort((a, b) => ORDER[a.stage] - ORDER[b.stage]).slice(0, 8).map(r => [`${r.company}: ${r.title}`, NAMES[r.stage], () => openRole(r.url), dot(r.stage)]) : [];
  picks = [...A.filter(a => !q || a[0].toLowerCase().includes(q)), ...R]; pi = 0; list();
}
function list() { $('#cl').innerHTML = picks.map((p, i) => `<li><button data-pick="${i}" class="${i === pi ? 'on' : ''}">${p[3]}<span>${esc(p[0])}</span><em>${esc(p[1])}</em></button></li>`).join('') || '<li class="pad dim">No match</li>'; $('#cl .on')?.scrollIntoView({block: 'nearest'}); }
function pickOne(i) { const p = picks[i]; if (p) { $('#dlg').close(); p[2](); } }
let nt;
function notes(o) { const n = $('#notes'), was = !n.hidden; n.hidden = o === undefined ? was : !o; if (!n.hidden) { $('#pad').value = S.notes; $('#pad').focus(); } }

/* ---------- drawing ---------- */
function side() {
  const b = {discover: of('new').length, apply: asks().length + at('ready').length, roles: active().length}, it = (k, t, c, x = '') => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ''}>${I[k]}<span>${t}</span>${c ? `<em class="${x}">${c}</em>` : ''}</button>`;
  const G = [['offer', 'Offer'], ['interview', 'Interview'], ['unsure', 'Not confirmed'], ['applied', 'Applied']].map(([k, t]) => [k, t, of(k).sort((a, b) => a.applied_on < b.applied_on ? 1 : -1)]).filter(g => g[2].length), late = dues().filter(r => gap(r.due) < 0).length;
  const h = `<h1>Internship HQ</h1><button class="find" data-cmd>${I.find}<span>Search</span><em>Cmd K</em></button><button data-todo>${I.todo}<span>Today's to-do</span>${todoNow().filter(t => !t.done).length ? `<em>${todoNow().filter(t => !t.done).length}</em>` : ''}</button><button data-notes>${I.notes}<span>Notes</span></button><h2>Screens</h2>${PAGES.slice(0, 7).map(([k, t]) => it(k, t, b[k], k === 'apply' ? 'hot' : '')).join('')}
    ${G.length ? '<h2>In progress</h2>' : ''}${G.map(([k, t, l]) => `<button data-set="filter" data-v="${k}" data-tab="roles">${dot(k)}<span>${t}</span><em>${l.length}</em></button>${l.slice(0, 6).map(r => `<button class="kid" data-role="${esc(r.url)}" ${tab === 'roles' && r.url === cur ? 'aria-current="true"' : ''}><span>${esc(r.company)}</span></button>`).join('')}`).join('')}
    <div class="end">${it('settings', 'Settings')}<p class="sm ${late ? 'red' : 'dim'}" style="padding:6px 9px">${late ? pl(late, 'reminder') + ' overdue' : 'Nothing overdue'}</p></div>`;
  if ($('#side').dataset.h !== h) { const y = $('#side').scrollTop; $('#side').innerHTML = h; $('#side').dataset.h = h; $('#side').scrollTop = y; }
}
function draw() {
  paint(); const b = live(); if ($('#live').dataset.h !== b) { $('#live').innerHTML = b; $('#live').dataset.h = b; } $('#live').hidden = !b;
  document.title = S.run.waiting ? 'Your turn: Internship HQ' : 'Internship HQ';
  if (noted === null || S.run.kind) noted = S.run.kind ? '' : S.run.note; else if (S.run.note && S.run.note !== noted) { noted = S.run.note; toast(noted); }
  side();
  const has = ['home', 'roles'].includes(tab), bar = `<h2>${I[tab]}${PAGES.find(p => p[0] === tab)[1]}</h2><button data-run="find" ${S.run.kind ? 'disabled' : ''}>Find new roles</button><button data-add>${I.plus}Add role</button>${has ? `<button data-rail aria-pressed="${rail}" aria-label="Show or hide details">${I.rail}</button>` : ''}`;
  if ($('#bar').dataset.h !== bar) { $('#bar').innerHTML = bar; $('#bar').dataset.h = bar; }
  const key = JSON.stringify([tab, tab === 'settings' ? [S.look, S.resumes] : [S.roles, S.todos, S.questions.length], !!S.run.kind, tab === 'home' && S.run.log.length, S.today, find, filter, view, deck, range, month, cur, flip, S.sent_today, S.profile.weekly_goal]);
  const a = document.activeElement, typing = a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.id !== 'find' && a.type !== 'color' && ($('#main').contains(a) || $('#rail').contains(a));
  if (key === drawn || typing || $('.drag')) return;
  const f = a?.id === 'find', pos = f && a.selectionStart, same = lastRail === tab + cur, y = same ? $('#main').scrollTop : 0, ly = $('.list ul')?.scrollTop || 0;
  drawn = key; lastRail = tab + cur; $('#main').innerHTML = {home, discover, sites, apply, roles, calendar, reports, settings}[tab]();
  const h = !has || !rail ? '' : tab === 'home' ? homeRail() : roleRail(); $('#rail').innerHTML = h; $('#rail').hidden = !h; $('#main').scrollTop = y; if ($('.list ul')) $('.list ul').scrollTop = ly;
  if (f) { $('#find').focus(); $('#find').setSelectionRange(pos, pos); }
}
const redraw = () => { drawn = ''; document.activeElement?.blur(); draw(); };
function go(t) { tab = PAGES.some(x => x[0] === t) ? t : 'home'; history.replaceState(null, '', '#' + tab); redraw(); $('#main').scrollTop = 0; }
function openRole(u) { const r = role(u); if (!r) return; cur = u; if (tab !== 'roles' || !pool().some(x => x.url === u)) { find = ''; filter = active().includes(r) ? 'active' : 'all'; } view = 'list'; lastRail = ''; go('roles'); }
function set(k, v) { if (k === 'filter') { filter = v; find = ''; } if (k === 'view') view = v; if (k === 'deck') deck = v; if (k === 'range') range = +v; }
const refresh = () => { if ($('#dlg').open && $('#dlg').dataset.kind === 'todo') todo(); };

document.addEventListener('click', async e => {
  const b = e.target.closest('button, a, .card'); if (!b || !S || b.tagName === 'A') return; const d = b.dataset, D = $('#dlg');
  if ('x' in d) return D.close();
  if ('hush' in d) return $('#toast').hidden = true;
  if ('undo' in d) { $('#toast').hidden = true; return undo && undo(); }
  if (d.pick) return pickOne(+d.pick);
  if ('cmd' in d) return command();
  if (d.due && b.classList.contains('drag')) return;
  if ('notes' in d) return notes($('#notes').hidden);
  if (d.set) { set(d.set, d.v); if (!d.tab) return redraw(); }
  if (d.tab) return go(d.tab);
  if (d.run) { D.close(); return api('run', {kind: d.run, urls: d.url ? [d.url] : []}); }
  if (d.relink) { show('Add the company\'s own form', `If ${esc(role(d.relink).company)}'s posting sends you to the company's website, open that page and paste its link here. If it's a Greenhouse, Lever or Ashby form, the bot can fill it in.`, '<div class="f"><label for="rUrl">Link to the form</label><input id="rUrl" type="url" placeholder="https://"></div>', `<button data-x>Cancel</button><button class="go" data-relinkgo="${esc(d.relink)}">Save link</button>`); return $('#rUrl').focus(); }
  if (d.relinkgo) { const to = $('#rUrl').value.trim(); if (await api('relink', {url: d.relinkgo, to})) { D.close(); if (cur === d.relinkgo) cur = to; redraw(); toast('Link saved'); } return; }
  if ('swap' in d) { const x = b.closest('.imp'), c = x.querySelector('.ic'), t = x.querySelector('.it'); [c.value, t.value] = [t.value, c.value]; return countIn(); }
  if (d.all) { $$('.imp .is').forEach(x => x.value = d.all); return; }
  if ('bringgo' in d) return bringIn();
  if ('file' in d) return $('#exp').click();
  if ('cv' in d) { show(d.cv ? `Resume for ${esc(role(d.cv).company)}` : 'Add a resume', 'Companies see the file name, so keep it simple.', '<div class="f"><label for="cvF">PDF file</label><input id="cvF" type="file" accept=".pdf,application/pdf"></div><div class="f"><label for="cvN">What to call it here</label><input id="cvN" placeholder="Software engineering"><p class="dim sm">Only you see this. Using a name you already have replaces that resume.</p></div>', `<button data-x>Cancel</button><button class="go" data-cvgo="${esc(d.cv)}">Save resume</button>`); return; }
  if ('cvgo' in d) { const f = $('#cvF').files[0], name = $('#cvN').value.trim(); if (!f || !name) return toast('Choose a PDF and give it a name.'); if (await api('resume', {name, file: f.name, data: await b64(f), url: d.cvgo})) { D.close(); redraw(); toast('Resume saved'); } return; }
  if (d.with) { D.close(); return api('run', {kind: 'together', urls: [d.with]}); }
  if ('stop' in d) return api('stop', {});
  if (d.reply) return api('reply', {reply: d.reply});
  if (d.move) { D.close(); return move(d.u, d.move); }
  if (d.swipe) return swipe(d.swipe);
  if ('ask' in d) return ask(d.ask);
  if ('answers' in d) return mine();
  if ('review' in d) return review();
  if (d.pic) return pic(d.pic);
  if ('add' in d) return add();
  if (d.tick) { const t = S.todos.find(x => x.id === +d.tick); await api('todo', {id: t.id, done: !t.done}); return refresh(); }
  if (d.today) { await api('todo', {id: +d.today, day: S.today}); return refresh(); }
  if (d.drop) { await api('todo', {id: +d.drop, remove: 1}); return refresh(); }
  if (d.did) { const r = role(d.did), o = {url: r.url, due: r.due, due_what: r.due_what}; if (await api('did', {url: d.did})) toast(`Done: ${o.due_what || 'Reminder'}, ${r.company}`, () => api('edit', o)); return; }
  if (d.prep) return api('prep', {url: d.prep});
  if (d.mail) return mail(d.mail);
  if ('copy' in d) { try { await navigator.clipboard.writeText($('#mBody').value); b.textContent = 'Copied'; } catch (x) { $('#mBody').select(); } return; }
  if (d.flip) { flip = (flip + +d.flip + active().length) % active().length; return redraw(); }
  if (d.month) { month = d.month === '0' ? S.today.slice(0, 7) : iso(new Date(+month.slice(0, 4), +month.slice(5) - 1 + +d.month, 1, 12)).slice(0, 7); return redraw(); }
  if ('export' in d) return exportCsv();
  if ('rail' in d) { rail = !rail; return redraw(); }
  if (d.theme) { return api('meta', {key: 'look', value: {theme: d.theme}}); }
  if ('noaccent' in d) return api('meta', {key: 'look', value: {theme: S.look.theme}});
  if ('addgo' in d) { const v = i => $(i).value; if (await api('add', {url: v('#aUrl'), company: v('#aCo'), title: v('#aTi'), location: v('#aLo')})) { D.close(); toast('Added to your shortlist'); } return; }
  if (b.id === 'send') { const u = picked(); D.close(); return api('run', {kind: 'send', urls: u}); }
  if ('save' in d) { const o = {}; for (const k in S.profile) o[k] = $('#m_' + k).value; if (await api('profile', o)) toast('Saved'); return; }
  if ('quit' in d) return api('quit', {});
  if (d.role) return openRole(d.role);
  if ('todo' in d) return todo();
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, i = f.querySelector('input'), v = i.value; if (!v.trim()) return; i.value = ''; i.blur();
  if ('newtoday' in f.dataset) { await api('todo', {text: v, day: S.today}); return todo(); }
  if (f.dataset.newtask) { await api('todo', {text: v, url: f.dataset.newtask}); $('#nt')?.focus({preventScroll: true}); }
});
document.addEventListener('change', async e => {
  const t = e.target, q = t.closest('.q');
  if (q && q.dataset.k) {
    const c = q.querySelector('.chips'), v = c ? [...c.querySelectorAll('input:checked')].map(x => x.value).join(' | ') : t.value, s = q.querySelector('.saved');
    s.textContent = 'Saving'; const ok = await api('answer', {key: q.dataset.k, answer: v}); s.textContent = ok ? v ? 'Saved' : 'Left blank' : 'Not saved'; s.className = 'saved ' + (ok ? 'green' : 'red'); return;
  }
  if (t.closest('.pick')) return count();
  if (t.closest('.imp')) return countIn();
  if (t.id === 'exp') { const f = t.files[0]; t.value = ''; return readFile(f); }
  if (t.id === 'accent') return api('meta', {key: 'look', value: {theme: S.look.theme, accent: t.value}});
  if (t.id === 'pStage') { t.blur(); return move(cur, t.value); }
  const f = {pRes: 'resume', pWhat: 'due_what', pDue: 'due'}[t.id]; if (f) { if (t.tagName === 'SELECT') t.blur(); return api('edit', {url: cur, [f]: t.value}); }
});
let mt;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'find') { find = t.value; draw(); }
  if (t.id === 'cq') hunt(t.value);
  if (t.closest?.('.imp')) countIn();
  if (t.id === 'paste') t.textContent = '';
  if (t.id === 'pMemo') { const u = cur, v = t.value; clearTimeout(mt); mt = setTimeout(() => api('edit', {url: u, memo: v}), 600); }
  if (t.id === 'pad') { $('#padsaved').textContent = 'Saving'; clearTimeout(nt); nt = setTimeout(async () => { $('#padsaved').textContent = await api('meta', {key: 'notes', value: t.value}) ? 'Saved' : 'Not saved'; }, 500); }
});
document.addEventListener('keydown', e => {
  if (!S) return; const D = $('#dlg');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return D.open && D.dataset.kind === 'cmd' ? D.close() : command(); }
  if (e.target.id === 'cq') { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pi = (pi + (e.key === 'ArrowDown' ? 1 : -1) + picks.length) % (picks.length || 1); list(); } if (e.key === 'Enter') { e.preventDefault(); pickOne(pi); } return; }
  if (e.key === 'Escape' && !$('#notes').hidden && !D.open) return notes(false);
  if (D.open || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.shiftKey && e.key === 'T') { e.preventDefault(); return todo(); }
  if (e.shiftKey && e.key === 'N') { e.preventDefault(); return notes(true); }
  if (/^[1-8]$/.test(e.key)) return go(PAGES[e.key - 1][0]);
  if (tab !== 'discover') return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); swipe('skipped'); }
  if (e.key === 'ArrowRight') { e.preventDefault(); swipe('shortlist'); }
  if (e.key.toLowerCase() === 'z' && last) { const u = last; last = null; api('move', {url: u, stage: 'new'}); toast('Brought back'); }
});
$('#dlg').addEventListener('close', () => { $('#dlg').dataset.kind = ''; });
$('#dlg').addEventListener('click', e => { if (e.target === $('#dlg')) $('#dlg').close(); });
let held = null; const spots = e => e.target.closest?.(held && held.u ? '.col' : '.day');
document.addEventListener('dragstart', e => { const c = e.target.closest?.('[draggable=true]'); if (!c) return; const d = c.dataset; held = d.u ? {u: d.u} : d.due ? {due: d.due} : {task: +d.duetask}; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => c.classList.add('drag')); });
const drop = () => { $$('.drag, .over').forEach(x => x.classList.remove('drag', 'over')); };
document.addEventListener('dragend', () => { drop(); held = null; });
document.addEventListener('dragover', e => { const c = held && spots(e); if (c) { e.preventDefault(); $$('.over').forEach(x => x !== c && x.classList.remove('over')); c.classList.add('over'); } });
document.addEventListener('drop', e => { const c = held && spots(e); if (!c) return; e.preventDefault(); const h = held; drop(); held = null; if (h.u) move(h.u, c.dataset.col); else if (h.due) api('edit', {url: h.due, due: c.dataset.day}); else api('todo', {id: h.task, day: c.dataset.day}); });
window.addEventListener('hashchange', () => S && go(location.hash.slice(1)));
(async function loop() { await api('state'); setTimeout(loop, S && S.run.kind ? 1000 : 4000); })();
}
