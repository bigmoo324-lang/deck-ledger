/* Deck Ledger - UI. Data lives in localStorage on this device only. */
(function () {
  'use strict';
  var E = window.Engine;
  var VERSION = '3.32'; // shown at the bottom of More
  var KEY = 'deckledger.v1', PREV = 'deckledger.prev';
  function snapshot(reason) { try { if (Object.keys(db.players).length) localStorage.setItem(PREV, JSON.stringify({ at: Date.now(), reason: reason, db: db })); } catch (e) { /* ignore */ } }
  function prevSnapshot() { try { var r = localStorage.getItem(PREV); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  var app = document.getElementById('app');

  // ---------------------------------------------------------------- state
  function blank() { return { v: 1, seq: 1, rev: 0, settings: {}, players: {}, decks: {}, games: [] }; }
  // Guest players and unknown decks exist only for the games they were in; drop any no game uses any more
  // (left behind by deleting, undoing or editing a game).
  function pruneGuestsIn(o) {
    var rp = {}, rd = {};
    (o.games || []).forEach(function (g) { (g.seats || []).forEach(function (s) { rp[s.p] = 1; rd[s.d] = 1; }); });
    Object.keys(o.players || {}).forEach(function (k) { if (o.players[k].anon && !rp[k]) delete o.players[k]; });
    Object.keys(o.decks || {}).forEach(function (k) { if (o.decks[k].anon && !rd[k]) delete o.decks[k]; });
  }
  // ---- December 2026 brackets. Data before then was on the original scale; it is converted once, on load or
  // import, through a fixed mapping fitted to the owner's own calls on where his decks moved: the bottom of old B3
  // (below 3.15) joins B2, the rest of old B3 low-mid is new B3, old B3 high + old B4 low is new B4, and old B4 mid
  // upwards and cEDH is new B5. Spreads (estimate uncertainty, update nudges) scale with the local stretch.
  var SCALE_K = [[1, 1], [2, 2], [3.15, 3], [11 / 3, 4], [13 / 3, 5], [6, 6]]; // [old, new]
  function pwl(v, a, b) { // piecewise-linear through SCALE_K, column a -> column b, straight beyond the ends
    var K = SCALE_K, i = 1; while (i < K.length - 1 && v > K[i][a]) i++;
    var p = K[i - 1], q = K[i]; return p[b] + (v - p[a]) * (q[b] - p[b]) / (q[a] - p[a]);
  }
  function oldToNew(v) { return typeof v === 'number' && isFinite(v) ? pwl(v, 0, 1) : v; }
  function stretchAt(v) { return (pwl(v + 1e-4, 0, 1) - pwl(v - 1e-4, 0, 1)) / 2e-4; }
  function toDec2026(o) {
    Object.keys(o.decks).forEach(function (k) {
      var d = o.decks[k], s0 = d.seed;
      if (typeof d.seedSd === 'number' && typeof s0 === 'number') d.seedSd = Math.round(d.seedSd * stretchAt(s0) * 1000) / 1000;
      (d.seedHist || []).forEach(function (h) { if (typeof h.sd === 'number' && typeof h.seed === 'number') h.sd = Math.round(h.sd * stretchAt(h.seed) * 1000) / 1000; h.seed = oldToNew(h.seed); });
      (d.updates || []).forEach(function (u) { if (typeof u.shift === 'number' && typeof s0 === 'number') u.shift *= stretchAt(s0); u.goal = oldToNew(u.goal); });
      d.seed = oldToNew(s0);
    });
    Object.keys(o.players).forEach(function (k) { var p = o.players[k]; if (typeof p.deckLevel === 'number') p.deckLevel = oldToNew(p.deckLevel); });
    o.games.forEach(function (g) { (g.feels || []).forEach(function (f) { f.est = oldToNew(f.est); }); });
    o.settings.scale = 'dec2026';
  }
  function normalize(d) {
    var o = blank();
    if (!d || typeof d !== 'object') return o;
    o.seq = d.seq || 1; o.rev = d.rev || 0; o.settings = d.settings || {};
    o.players = d.players || {}; o.decks = d.decks || {}; o.games = d.games || [];
    Object.keys(o.decks).forEach(function (k) { var dk = o.decks[k]; dk.updates = dk.updates || []; delete dk.ref; if (dk.anon && /^x\d{4}$/.test(dk.id) && dk.seed === 3.5 && dk.autoSeed == null) dk.autoSeed = true; });
    o.games.forEach(function (g) { g.feels = g.feels || []; });
    pruneGuestsIn(o);
    if (o.settings.scale !== 'dec2026') toDec2026(o);
    var mx = o.seq;
    o.games.forEach(function (g) { if (g.seq >= mx) mx = g.seq + 1; });
    Object.keys(o.decks).forEach(function (k) { o.decks[k].updates.forEach(function (u) { if (u.seq >= mx) mx = u.seq + 1; }); });
    o.seq = mx;
    // estimates that predate estimate dates: stamp them now, so every later game is a fair test of them
    Object.keys(o.decks).forEach(function (k) { var dk = o.decks[k]; if (!dk.anon && !dk.needsSeed && dk.seedSeq == null) { dk.seedSeq = o.seq; dk.seedDate = today(); dk.seedPre = true; } });
    return o;
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY); if (!raw) return blank();
      var d = JSON.parse(raw);
      if (!d.settings || d.settings.scale !== 'dec2026') { // first open after the December 2026 change: keep the original, and convert any game in progress too
        try { if (!localStorage.getItem(KEY + '.preDec2026')) localStorage.setItem(KEY + '.preDec2026', raw); } catch (e2) { /* storage full: carry on */ }
        try { var dr = localStorage.getItem('deckledger.draft'); if (dr) { var dj = JSON.parse(dr); (dj && dj.seats || []).forEach(function (st) { if (st.d && typeof st.d === 'object') st.d.anonSeed = oldToNew(st.d.anonSeed); }); localStorage.setItem('deckledger.draft', JSON.stringify(dj)); } } catch (e3) { /* ignore */ }
      }
      var o = normalize(d); if (raw.indexOf('"scale":"dec2026"') < 0) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e4) { /* ignore */ } }
      return o;
    } catch (e) { /* fall through */ }
    return blank();
  }
  var db = load();
  var fitCache = null;
  function F() { return fitCache || (fitCache = E.fit(db)); }
  // Table-size factors are learned in a background worker after every few new 4- or 5+-player games.
  var podWorker = null, podBusy = false;
  function bigCounts() { var c = { n4: 0, n5: 0 }; db.games.forEach(function (g) { var k = E.podClass(g.seats.length); if (k === 4) c.n4++; else if (k === 5) c.n5++; }); return c; }
  function podStale() {
    if (!E.settingsOf(db).usePod) return false;
    var c = bigCounts(), pl = db.settings.podLearned; if (!c.n4 && !c.n5) return false;
    return !pl || Math.abs((pl.n4 || 0) - c.n4) >= 5 || Math.abs((pl.n5 || 0) - c.n5) >= 3;
  }
  function maybeLearnPod() {
    if (podBusy || !podStale() || typeof Worker === 'undefined') return;
    try { podWorker = podWorker || new Worker('worker.js'); } catch (e) { return; }
    podBusy = true;
    podWorker.onmessage = function (ev) {
      podBusy = false; if (!ev.data || !ev.data.ok) return;
      db.settings.podLearned = ev.data.r; save();
      var a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) render();
    };
    podWorker.onerror = function () { podBusy = false; };
    podWorker.postMessage(JSON.parse(JSON.stringify({ settings: db.settings, players: db.players, decks: db.decks, games: db.games })));
  }
  function save() {
    db.rev++; fitCache = null; setTimeout(maybeLearnPod, 1200);
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast('Could not save: storage is full or blocked'); }
  }
  function uid() { return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }
  function nextSeq() { return db.seq++; }
  function today() { return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function S() { return E.settingsOf(db); }

  var route = { name: 'decks' }, stack = [], sheet = null, form = {}, draft = null, feelSel = {};
  // Each tab remembers where you were (screen, back stack, half-filled form, scroll). The Log tab keeps the
  // game you are logging until you save it or start over, and that draft also survives closing the app.
  var curTab = 'decks', tabState = {}, DRAFT = 'deckledger.draft', logDraft = loadDraft();
  function loadDraft() { try { var r = localStorage.getItem(DRAFT); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function persistDraft() {
    var d = curTab === 'log' ? (draft && !draft.editId && draft.touched ? draft : null) : logDraft;
    try { if (d) localStorage.setItem(DRAFT, JSON.stringify(d)); else localStorage.removeItem(DRAFT); } catch (e) { /* ignore */ }
  }
  function cleanDraft(d) {
    if (!d || !Array.isArray(d.seats)) return null;
    d.seats.forEach(function (s) {
      if (s.p && s.p !== 'guest' && !db.players[s.p]) s.p = null;
      if (typeof s.d === 'string' && !db.decks[s.d]) s.d = null;
    });
    if (d.winner != null && !d.seats[d.winner]) d.winner = null;
    if (d.feels) Object.keys(d.feels).forEach(function (k) { if (!db.decks[k]) delete d.feels[k]; });
    return d;
  }
  function resetTabs() { tabState = {}; logDraft = null; draft = null; curTab = 'decks'; persistDraft(); }
  var ui = { deckFilter: null };

  // ---------------------------------------------------------------- helpers
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function sgn(x) { return (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2); }
  // ---- Shown scale. Everything is stored on the December 2026 brackets; Settings can show the old labels instead.
  function newScale() { return !db || !db.settings || db.settings.bracketScale !== 'old'; }
  function toD(v) { return typeof v !== 'number' || newScale() ? v : pwl(v, 1, 0); }   // stored -> shown
  function fromD(v) { return typeof v !== 'number' || newScale() ? v : pwl(v, 0, 1); } // shown -> stored
  function slopeD(v) { return newScale() ? (toD(v + 1e-4) - toD(v - 1e-4)) / 2e-4 : 1; } // shown units per model unit near v
  function lab(v) { return E.labelFor(toD(v)); }
  function num(v) { return toD(v).toFixed(2); }
  function sdD(v, sd, dp) { return (sd * slopeD(v)).toFixed(dp == null ? 2 : dp); }
  function myId() { var m = db.settings.me; return m && db.players[m] ? m : null; }
  function pName(id) { var p = db.players[id]; return id === 'guest' ? 'Guest' : p ? (p.anon ? 'Guest' : p.name) : '?'; }
  function dName(d) {
    if (d && typeof d === 'object') return 'Unknown deck';
    var x = db.decks[d]; return x ? (x.anon ? 'Unknown deck' : x.name) : '?';
  }
  function pLink(id, cls) { var p = db.players[id]; if (!p || p.anon) return esc(pName(id)); return '<a class="lnk' + (cls ? ' ' + cls : '') + '" data-act="open" data-name="player" data-id="' + id + '">' + esc(p.name) + '</a>'; }
  // ---------------------------------------------------------------- commanders and their art
  // commanders.json: every card that can be a commander, from Scryfall ([name, id without dashes, colours]).
  // A deck stores its commander's id in .art ('' = looked, no match); the art itself loads from Scryfall's CDN.
  var CMD = null, cmdLoading = null;
  function cmdNorm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s*\(\d+\)\s*$/, '').replace(/^a-(?=\S)/, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function loadCommanders(cb) {
    if (CMD) { if (cb) cb(); return; }
    if (!cmdLoading) cmdLoading = fetch('commanders.json').then(function (r) { return r.json(); }).then(function (list) {
      var all = list.map(function (c) { return { n: c[0], id: c[1], ci: c[2], k: cmdNorm(c[0]), f: cmdNorm(c[0].split(' // ')[0]) }; }), map = {};
      all.forEach(function (c) { if (!map[c.k]) map[c.k] = c; if (!map[c.f]) map[c.f] = c; });
      CMD = { list: all, map: map }; backfillArt();
    }).catch(function () { cmdLoading = null; });
    if (cb) cmdLoading.then(function () { if (CMD) cb(); });
  }
  function cmdFind(name) {
    if (!CMD || !name) return null;
    var k = cmdNorm(name); if (CMD.map[k]) return CMD.map[k];
    var first = cmdNorm(String(name).split(/\s+(?:\+|&|and)\s+|\s*\/\/?\s*/)[0]); if (first && CMD.map[first]) return CMD.map[first];
    if (k.length >= 4) { var hits = CMD.list.filter(function (c) { return c.k.indexOf(k) === 0; }); if (hits.length === 1) return hits[0]; }
    return null;
  }
  function cmdSuggest(q) {
    var k = cmdNorm(q); if (!CMD || k.length < 2) return [];
    var a = [], b = [], c = [];
    CMD.list.forEach(function (x) { if (x.k.indexOf(k) === 0) a.push(x); else if (x.k.indexOf(' ' + k) >= 0) b.push(x); else if (k.length >= 3 && x.k.indexOf(k) >= 0) c.push(x); });
    return a.concat(b, c).slice(0, 6);
  }
  function artUrl(id) {
    if (!id || id.length !== 32) return '';
    return 'https://cards.scryfall.io/art_crop/front/' + id[0] + '/' + id[1] + '/' + id.slice(0, 8) + '-' + id.slice(8, 12) + '-' + id.slice(12, 16) + '-' + id.slice(16, 20) + '-' + id.slice(20) + '.jpg';
  }
  function artImg(id, cls) { if (!id || db.settings.showArt === false) return ''; return '<img class="' + (cls || 'art-thumb') + '" src="' + artUrl(id) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'; }
  function deckArt(d, cls) { return d && !d.anon && d.art ? artImg(d.art, cls) : ''; }
  // set a deck's art from the commander you picked, else by matching its commander or name
  function setArt(x, pickId) { if (pickId) { x.art = pickId; return; } if (!CMD) return; var m = cmdFind(x.commander || x.name); x.art = m ? m.id : ''; }
  // once the list has loaded, match every deck that has not been looked at yet (art does not affect ratings)
  function backfillArt() {
    var n = 0; Object.keys(db.decks).forEach(function (k) { var x = db.decks[k]; if (x.anon || x.art !== undefined) return; var m = cmdFind(x.commander || x.name); x.art = m ? m.id : ''; n++; });
    if (!n) return;
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
    var a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) render();
  }
  function suggestBox(f) { return '<div class="suggest" data-suggest="' + f + '"></div>'; }
  function updateSuggest(t) {
    var box = document.querySelector('.suggest[data-suggest="' + t.dataset.f + '"]'); if (!box) return;
    var hits = cmdSuggest(t.value), exact = hits.length === 1 && cmdNorm(hits[0].n) === cmdNorm(t.value);
    box.innerHTML = exact ? '' : hits.map(function (x) { return '<button class="sug" data-act="pickCmd" data-f="' + t.dataset.f + '" data-id="' + x.id + '">' + artImg(x.id) + '<span>' + esc(x.n) + '</span></button>'; }).join('');
  }
  function dLink(id, cls) { var d = db.decks[id]; if (!d || d.anon) return esc(dName(id)); return '<a class="lnk' + (cls ? ' ' + cls : '') + '" data-act="open" data-name="deck" data-id="' + id + '">' + esc(d.name) + '</a>'; }
  function cmdrText(d) { return d && d.commander && d.commander !== d.name ? d.commander : ''; }
  var WHY = { owner: 'owner\u2019s usual level', declared: 'owner\u2019s Playgroup bracket', ownerAvg: 'average of owner\u2019s estimated decks', table: 'your deck\u2019s level at the table', 'default': 'no information' };
  function estStatus(d, res) {
    if (!d || d.anon) return '';
    if (d.needsSeed) return '<span class="pill">not estimated \u00b7 assumed ' + lab(res.seeds[d.id]) + '</span>';
    return '<span class="pill accent">your estimate ' + seedLabel(toD(d.seed)) + estNum(d) + ' \u00b7 ' + estConf(d) + '</span>';
  }
  function conf(sd) { return sd < 0.3 ? 'solid' : sd < 0.5 ? 'fair' : sd < 0.75 ? 'rough' : 'mostly a guess'; }
  function toast(msg) {
    var old = document.querySelector('.toast'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2400);
  }
  function rangeBar(mean, sd, big) {
    var lo = clamp((toD(mean - sd) - 1) / 5 * 100, 0, 100), hi = clamp((toD(mean + sd) - 1) / 5 * 100, 0, 100), pos = clamp((toD(mean) - 1) / 5 * 100, 0, 100);
    return '<div class="range' + (big ? ' big' : '') + '"><div class="band" style="left:' + lo + '%;width:' + Math.max(hi - lo, 1) + '%"></div><div class="dot" style="left:' + pos + '%"></div></div>' +
      (big ? '<div class="scale"><span>B1</span><span>B2</span><span>B3</span><span>B4</span><span>B5</span></div>' : '');
  }
  function lastUsed() {
    var lp = {}, ld = {}, pil = {};
    db.games.forEach(function (g) {
      g.seats.forEach(function (s) {
        lp[s.p] = Math.max(lp[s.p] || 0, g.seq); ld[s.d] = Math.max(ld[s.d] || 0, g.seq);
        pil[s.p + '|' + s.d] = Math.max(pil[s.p + '|' + s.d] || 0, g.seq);
      });
    });
    return { p: lp, d: ld, pil: pil };
  }
  function gkey(g) { return E.keyOf(g.date, g.seq); }
  function seedChips() {
    var sb = form.sb || 3, st = form.st == null ? 1 : form.st;
    var h = '<div class="chips">';
    for (var b = 1; b <= 5; b++) h += '<button class="chip' + (b === sb ? ' on' : '') + '" data-act="sb" data-v="' + b + '">Bracket ' + b + '</button>';
    h += '</div><div class="chips">';
    ['Low', 'Mid', 'High'].forEach(function (t, i) { h += '<button class="chip' + (i === st ? ' on' : '') + '" data-act="st" data-v="' + i + '">' + t + '</button>'; });
    return h + '</div>';
  }
  // Thirds are numbered 0..14 across B1 low..B5 high; their centres are 1 + (i + 0.5) / 3.
  function thirdIdx() { return ((form.sb || 3) - 1) * 3 + (form.st == null ? 1 : form.st); }
  function thirdVal(i) { return 1 + (i + 0.5) / 3; }
  function seedFromForm() {
    if (typeof form.exact === 'number') return form.exact;
    var i = thirdIdx(), j = form.half === 'up' ? i + 1 : form.half === 'down' ? i - 1 : null;
    return j != null && j >= 0 && j <= 14 ? (thirdVal(i) + thirdVal(j)) / 2 : thirdVal(i);
  }
  function isHalf(v) { var k = v * 3; return Math.abs(k - Math.round(k)) < 1e-6 && v > 1.2 && v < 5.8; } // exactly between two thirds
  // Shown label for an estimate: halfway points read "B2 mid/high" or "B2 high/B3 low".
  function seedLabel(v) {
    if (!isHalf(v)) return E.labelFor(v);
    var a = E.labelFor(v - 1 / 6), b = E.labelFor(v + 1 / 6);
    return a.split(' ')[0] === b.split(' ')[0] ? a + '/' + b.split(' ')[1] : a + '/' + b;
  }
  // Loads a saved estimate: thirds and halfway points use the chips; anything else (set in Advanced) is kept exact.
  function seedToForm(seed) {
    form.origSeed = seed; seed = toD(seed); form.origDisp = seed; // an untouched estimate saves back exactly as it was
    form.half = null;
    if (isHalf(seed)) { var lo = seed - 1 / 6; form.sb = clamp(Math.floor(lo), 1, 5); form.st = E.tierOf(lo); form.half = 'up'; form.exact = null; return; }
    form.sb = clamp(Math.floor(seed), 1, 5); form.st = E.tierOf(seed); form.exact = Math.abs(seed - E.seedValue(form.sb, form.st)) > 1e-6 ? seed : null;
  }
  function halfChips() {
    if (typeof form.exact === 'number') return '';
    var i = thirdIdx(), name = function (j) { return seedLabel(thirdVal(j)); };
    var h = '<div class="chips half"><span class="small muted">Torn? Go halfway to</span>';
    if (i > 0) h += '<button class="chip' + (form.half === 'down' ? ' on' : '') + '" data-act="half" data-v="down">' + name(i - 1) + '</button>';
    if (i < 14) h += '<button class="chip' + (form.half === 'up' ? ' on' : '') + '" data-act="half" data-v="up">' + name(i + 1) + '</button>';
    return h + '</div>';
  }
  function seedSdDefault() { return E.settingsOf(db).seedSd * (E.CONF[form.conf || 'fair'] || 1) * slopeD(fromD(seedFromForm())); } // in shown units
  function r2(x) { return Math.round(x * 100) / 100; }


  var SKILL_LABELS = [['weak', 'Weaker'], ['avg', 'Typical'], ['strong', 'Stronger'], ['very', 'Much stronger']];
  function skillBlock() {
    return '<label>Pilot skill, compared with the typical player at your table</label><div class="seg">' + SKILL_LABELS.map(function (c) {
      return '<button class="' + ((form.skill || 'avg') === c[0] ? 'on' : '') + '" data-act="setSkill" data-v="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<label>How sure are you?</label><div class="seg">' + CONF_LABELS.map(function (c) {
      return '<button class="' + ((form.skillConf || 'fair') === c[0] ? 'on' : '') + '" data-act="setSkillConf" data-v="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<p class="small muted">A starting point only. "Typical" means the average pilot in your group, so rate people against each other rather than against you.</p>';
  }
  function deckLevelBlock() {
    var on = form.dlOn;
    var h = '<label>Their unestimated decks are usually around</label>';
    h += '<div class="chips"><button class="chip' + (!on ? ' on' : '') + '" data-act="dlOff">Not set</button>';
    for (var b = 1; b <= 5; b++) h += '<button class="chip' + (on && form.dlb === b ? ' on' : '') + '" data-act="dlb" data-v="' + b + '">Bracket ' + b + '</button>';
    h += '</div>';
    if (on) h += '<div class="chips">' + ['Low', 'Mid', 'High'].map(function (t, i) { return '<button class="chip' + (form.dlt === i ? ' on' : '') + '" data-act="dlt" data-v="' + i + '">' + t + '</button>'; }).join('') + '</div>';
    h += '<p class="small muted">Used for decks of theirs you never estimated, including games you were not in. Without it the app uses the average of their decks you have estimated (three or more), else the table level. If someone always brings weaker or stronger decks than the table, set this, or their results get blamed on their piloting instead.</p>';
    return h;
  }
  function readDeckLevel() {
    if (!form.dlOn) return null;
    if (form.dlOrig != null && form.dlb === form.dlOrigB && form.dlt === form.dlOrigT) return form.dlOrig; // unchanged: keep exactly
    return fromD(E.seedValue(form.dlb || 3, form.dlt == null ? 1 : form.dlt));
  }
  function loadDeckLevel(p) { if (typeof p.deckLevel === 'number') { var v = toD(p.deckLevel); form.dlOn = true; form.dlb = clamp(Math.floor(v), 1, 5); form.dlt = E.tierOf(v); form.dlOrig = p.deckLevel; form.dlOrigB = form.dlb; form.dlOrigT = form.dlt; } else { form.dlOn = false; form.dlb = 3; form.dlt = 1; form.dlOrig = null; } }
  function applySkill(pl) { pl.skill = form.skill || 'avg'; pl.skillConf = form.skillConf || 'fair'; var dl = readDeckLevel(); if (dl != null) pl.deckLevel = dl; else delete pl.deckLevel; }
  function skillText(p) { var x = SKILL_LABELS.filter(function (l) { return l[0] === (p.skill || 'avg'); })[0]; return x[1].toLowerCase(); }

  var CONF_LABELS = [['rough', 'Rough guess'], ['fair', 'Fairly sure'], ['solid', 'Know it well']];
  function estDateText(d) {
    if (!d.seedDate) return '';
    var prev = d.seedHist && d.seedHist.length ? d.seedHist[d.seedHist.length - 1] : null;
    return ' \u00b7 ' + (d.seedPre ? 'set before ' : 'set ') + esc(d.seedDate) + (prev ? ' (was ' + seedLabel(toD(prev.seed)) + ')' : '');
  }
  function confText(c) { var x = CONF_LABELS.filter(function (l) { return l[0] === (c || 'fair'); })[0]; return x[1].toLowerCase(); }
  function estConf(d) { return typeof d.seedSd === 'number' ? '\u00b1' + sdD(d.seed, d.seedSd) + ' brackets' : confText(d.conf); }
  function estNum(d) { if (typeof d.seed !== 'number') return ''; var v = toD(d.seed); return !isHalf(v) && Math.abs(v - E.seedValue(clamp(Math.floor(v), 1, 5), E.tierOf(v))) > 1e-6 ? ' (' + v.toFixed(2) + ')' : ''; }
  function seedBlock() {
    var v = seedFromForm(), sdv = typeof form.sdx === 'number' ? form.sdx : seedSdDefault();
    var h = '<label>How sure are you about this estimate?</label><div class="seg">' + CONF_LABELS.map(function (c) {
      return '<button class="' + (typeof form.sdx !== 'number' && (form.conf || 'fair') === c[0] ? 'on' : '') + '" data-act="setConf" data-v="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<label>Your best guess at its strength</label>' + seedChips() + halfChips();
    h += '<p class="small muted">Starting estimate: <b id="seedout">' + seedOut(v, form.adv ? sdv : null) + '</b>.</p>';
    h += '<button class="small muted" style="padding:2px 0 8px" data-act="seedAdv">' + (form.adv ? 'Hide fine-tuning' : 'Fine-tune\u2026') + (!form.adv && (typeof form.exact === 'number' || typeof form.sdx === 'number') ? ' (in use)' : '') + ' \u25be</button>';
    if (form.adv) {
      h += '<div class="card adv">' +
        '<label>Exact rating: <b id="exactout">' + v.toFixed(2) + '</b></label>' +
        '<input type="range" class="slider" data-seed="exact" min="1" max="5.99" step="0.01" value="' + v.toFixed(2) + '">' +
        '<div class="scale"><span>B1</span><span>B2</span><span>B3</span><span>B4</span><span>B5</span></div>' +
        '<label>Uncertainty: <b id="sdout">\u00b1' + sdv.toFixed(2) + '</b> brackets</label>' +
        '<input type="range" class="slider" data-seed="sdx" min="0.1" max="1.2" step="0.05" value="' + sdv.toFixed(2) + '">' +
        '<p class="small muted">About 2 times in 3, the true strength is within this distance of your estimate. The presets are \u00b1' + [ 'solid', 'fair', 'rough'].map(function (c) { return (E.settingsOf(db).seedSd * E.CONF[c] * slopeD(fromD(v))).toFixed(2); }).join(', \u00b1') + '. Smaller means early results move the rating less.</p>' +
        ((typeof form.exact === 'number' || typeof form.sdx === 'number') ? '<button class="btn sec small" data-act="seedAdvReset">Back to the presets</button>' : '') +
        '</div>';
    }
    return h;
  }
  function seedOut(v, sd) { return seedLabel(v) + (typeof form.exact === 'number' || sd != null ? ' \u00b7 ' + v.toFixed(2) : '') + (sd != null ? ' \u00b1' + sd.toFixed(2) : ''); }
  function readSeed() {
    var raw = seedFromForm(), seed;
    if (typeof form.origSeed === 'number' && Math.abs(raw - form.origDisp) < 1e-9) seed = form.origSeed; // untouched
    else seed = fromD(typeof form.exact === 'number' ? r2(raw) : raw);
    var sd = null, conf = form.conf || 'fair';
    if (typeof form.sdx === 'number') {
      sd = typeof form.origSd === 'number' && Math.abs(form.sdx - form.origSdDisp) < 1e-9 && seed === form.origSeed ? form.origSd : Math.round(form.sdx / slopeD(seed) * 1000) / 1000;
      var base = E.settingsOf(db).seedSd; conf = sd / base < 0.8 ? 'solid' : sd / base < 1.25 ? 'fair' : 'rough'; // nearest label, for places that show one
    }
    return { seed: seed, conf: conf, sd: sd };
  }
  // Setting an estimate records when (date and the game counter), so later games can test it fairly.
  function applySeed(deck, sd) {
    var changed = !!deck.needsSeed || deck.seed !== sd.seed || deck.conf !== sd.conf || (deck.seedSd == null ? null : deck.seedSd) !== sd.sd;
    if (changed && !deck.needsSeed && deck.seedSeq != null) { deck.seedHist = deck.seedHist || []; deck.seedHist.push({ seed: deck.seed, conf: deck.conf, sd: deck.seedSd, date: deck.seedDate, pre: deck.seedPre || undefined }); }
    deck.seed = sd.seed; deck.conf = sd.conf; if (sd.sd != null) deck.seedSd = sd.sd; else delete deck.seedSd; delete deck.ref;
    if (changed) { deck.seedDate = today(); deck.seedSeq = db.seq; delete deck.seedPre; }
  }

  // ---------------------------------------------------------------- navigation
  var hist = { depth: 0 };
  function pushHist() { try { history.pushState({ dl: ++hist.depth }, ''); } catch (e) { /* ignore */ } }
  function popHist(fn) { if (hist.depth > 0) { hist.pending = fn || null; history.back(); return true; } return false; }
  function nav(name, params) { if (sheet && sheet.dirty) sheetGone(); stack.push(route); route = Object.assign({ name: name }, params || {}); form = {}; sheet = null; pushHist(); render(true); }
  function back() { route = stack.pop() || { name: 'decks' }; form = {}; sheet = null; render(true); }
  function openSheet(sh) { sheet = sh; if (ui.search) { delete ui.search.sheetP; delete ui.search.sheetD; } pushHist(); render(); }
  window.addEventListener('popstate', function (e) {
    // Android back button / browser back: close a sheet, else go back a screen, else return to Decks.
    var d = e.state && typeof e.state.dl === 'number' ? e.state.dl : 0;
    hist.depth = d;
    if (hist.pending) { var fn = hist.pending; hist.pending = null; fn(); return; }
    if (sheet) { sheetGone(); render(); return; }
    if (stack.length) { back(); return; }
    if (route.name !== 'decks' || curTab !== 'decks') tab('decks');
  });
  try { history.replaceState({ dl: 0 }, ''); } catch (e) { /* ignore */ }
  function tab(name) {
    var main = document.querySelector('main'), sc = main ? main.scrollTop : 0, same = name === curTab;
    if (curTab === 'log') logDraft = draft && !draft.editId && draft.touched ? draft : null;
    else tabState[curTab] = { route: route, stack: stack, form: form, draft: draft, scroll: sc };
    sheet = null; curTab = name;
    if (name === 'log') {
      draft = cleanDraft(logDraft);
      if (draft) { stack = []; form = {}; route = { name: 'log' }; render(true); } else startLog();
      return;
    }
    var st = !same && tabState[name];
    if (st && st.route && V[st.route.name]) {
      route = st.route; stack = st.stack; form = st.form; draft = st.draft; render(true);
      var m = document.querySelector('main'); if (m) m.scrollTop = st.scroll || 0;
      return;
    }
    delete tabState[name]; stack = []; form = {}; draft = null; route = { name: name }; render(true); // tapping the tab you are on: back to its main screen
  }
  var TAB_OF = { decks: 'decks', deck: 'decks', newdeck: 'decks', editdeck: 'decks', update: 'decks', review: 'decks', game: 'history', day: 'history', games: 'history', mergedeck: 'decks', stats: 'more',
    players: 'players', player: 'players', newplayer: 'players', editplayer: 'players', guests: 'players', promote: 'players',
    log: 'log', luck: 'log', felt: 'log', history: 'history', more: 'more', welcome: 'more' };
  var ICONS = {
    decks: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    players: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M17 14.2c2.3.2 4 2 4 4.8"/>',
    log: '<path d="M12 5v14M5 12h14"/>',
    history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    more: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
  };
  function tabbar() {
    var cur = curTab;
    var items = [['decks', 'Decks'], ['players', 'Players'], ['log', 'Log game'], ['history', 'History'], ['more', 'More']];
    return '<nav class="tabs">' + items.map(function (it) {
      var on = cur === it[0] ? ' on' : '';
      if (it[0] === 'log') return '<button class="plus' + on + '" data-act="tab" data-v="log" aria-label="Log game"><span class="dot"><svg viewBox="0 0 24 24">' + ICONS.log + '</svg></span><span>Log game</span></button>';
      return '<button class="' + on.trim() + '" data-act="tab" data-v="' + it[0] + '"><svg viewBox="0 0 24 24">' + ICONS[it[0]] + '</svg><span>' + it[1] + '</span></button>';
    }).join('') + '</nav>';
  }

  // ---------------------------------------------------------------- views
  var V = {};

  V.welcome = function () {
    return { title: 'Deck Ledger', body:
      '<p>Track Commander games and learn how strong your decks really are, from results rather than gut feeling.</p>' +
      '<p class="muted small">Everything stays on this device. Nothing is uploaded.</p>' +
      '<label>Your name</label><input type="text" data-f="name" data-autofocus value="' + esc(form.name || '') + '" placeholder="e.g. Mikey" autocomplete="off">' + skillBlock() +
      '<button class="btn" data-act="createMe">Get started</button>' +
      '<button class="btn sec" data-act="pickImport">I have a backup to import</button>' + (prevSnapshot() ? '<button class="btn sec" data-act="restorePrev">Restore the data that was erased</button>' : '') + importInput() };
  };

  function backupBanner() {
    var due = backupDue(); if (!due) return '';
    return '<div class="card" style="padding:0"><div class="row"><button class="grow" style="padding:12px 14px" data-act="export"><div class="name">Back up your data</div><div class="sub">' + due.since + ' games since ' + (due.days == null ? 'you started, and no backup yet' : 'your last backup, ' + due.days + ' days ago') + '. Save it to iCloud Drive, Google Drive or email, not just this phone.</div></button><button class="icon" style="margin-right:10px" data-act="snoozeBackup" aria-label="Remind me in a week">\u2715</button></div></div>';
  }
  V.decks = function () {
    var res = F(), me = myId(), lp = lastPlayed();
    var filt = ui.deckFilter || (me ? 'mine' : 'all');
    var list = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return !d.anon; });
    var total = list.length;
    if (filt === 'mine' && me) list = list.filter(function (d) { return d.ownerId === me; });
    var ctl = listCtl('deckCtl', { defaultSort: 'rating', sorts: [['rating', 'Rating'], ['games', 'Games'], ['recent', 'Recent'], ['name', 'A–Z']] });
    var stats = function (d) { return res.deck[d.id]; }, last = function (d) { return lp.d[d.id]; };
    list = sortBy('deckCtl', applyCtl('deckCtl', list, stats, last), stats, last, function (d) { return d.name; }, function (d) { return res.deck[d.id].mean; })
      .filter(function (d) { return matches('decks', d.name + ' ' + (d.commander || '') + ' ' + (d.ownerId ? pName(d.ownerId) : '')); });
    var rank = 0;
    var cards = list.map(function (d) {
      var r = res.deck[d.id], l = lp.d[d.id];
      if (!d.retired) rank++;
      return '<button class="card' + (d.retired ? ' dim' : '') + '" data-act="open" data-name="deck" data-id="' + d.id + '">' +
        '<div class="row"><div class="rank">' + (d.retired ? '' : rank) + '</div>' + deckArt(d) + '<div class="grow"><div class="name">' + esc(d.name) + (d.retired ? '<span class="pill">retired</span>' : '') + (d.needsSeed ? '<span class="pill">not estimated</span>' : '') + '</div>' +
        (cmdrText(d) ? '<div class="sub">' + esc(cmdrText(d)) + '</div>' : '') +
        '<div class="sub">' + (d.ownerId ? pLink(d.ownerId) : 'No owner') + ' · ' + r.wins + ' won of ' + r.games + (l ? ' · last ' + esc(l.date) : '') + '</div></div>' +
        '<div class="rate"><b>' + lab(r.mean) + '</b><span>' + num(r.mean) + ' ±' + sdD(r.mean, r.sd, 1) + '</span></div></div>' +
        rangeBar(r.mean, r.sd) + '</button>';
    }).join('');
    var chips = me ? '<div class="seg"><button class="' + (filt === 'mine' ? 'on' : '') + '" data-act="deckFilter" data-v="mine">My decks</button><button class="' + (filt === 'all' ? 'on' : '') + '" data-act="deckFilter" data-v="all">Everyone’s</button></div>' : '';
    var pending = Object.keys(db.decks).filter(function (k) { var d = db.decks[k]; return !d.anon && !d.retired && d.needsSeed && !d.reviewed; }).length;
    var banner = pending && !db.settings.hideReview ? '<div class="card" style="padding:0"><div class="row"><button class="grow" style="padding:12px 14px" data-act="open" data-name="review"><div class="name">Review estimates</div><div class="sub">' + pending + ' deck' + (pending === 1 ? '' : 's') + ' assumed to match the table</div></button><button class="icon" style="margin-right:10px" data-act="hideReview" aria-label="Dismiss">\u2715</button></div></div>' : '';
    var undo = ui.lastGame && db.games.some(function (g) { return g.id === ui.lastGame; }) ? '<div class="row" style="margin:0 0 8px"><span class="small muted grow">Game logged.</span><button class="btn sec small" style="margin:0" data-act="undoGame">Undo last game</button><button class="small muted" style="margin-left:8px" data-act="dismissUndo">✕</button></div>' : '';
    var empty = !cards ? '<div class="empty">' + (total ? 'Nothing matches these filters.' : 'No decks yet. Add your first deck, then log some games.') + '</div>' : '';
    return { title: 'Decks', right: '<button class="icon" data-act="open" data-name="newdeck" aria-label="New deck">+</button>',
      body: chips + searchBox('decks', 'Search decks or owners') + ctl + undo + backupBanner() + banner + cards + empty + '<button class="btn sec" data-act="open" data-name="newdeck">New deck</button>' +
        '<button class="btn sec" data-act="open" data-name="stats">Stats and prediction accuracy</button>' +
        '<p class="muted small">Ratings are learned from results. The bar shows the estimate and how sure the app is: a narrow bar means more evidence. Retire a deck from its Edit screen to hide it here and in pickers.</p>' };
  };

  V.deck = function () {
    var d = db.decks[route.id]; if (!d) return notFound();
    var res = F(), r = res.deck[d.id], ups = E.sortedUpdates(d);
    var vers = ups.map(function (u, i) {
      var v = r.versions[i + 1];
      return '<div class="card"><div class="row"><div class="grow"><div class="name">' + esc(u.date) + '</div><div class="sub">' + u.cards + ' card' + (u.cards === 1 ? '' : 's') + ' changed · ' + (u.goal != null ? 'aiming for ' + lab(u.goal) : u.dir === 'up' ? 'aiming stronger' : u.dir === 'down' ? 'aiming weaker' : 'same level') + '</div></div>' +
        '<div class="rate"><b>' + lab(v.mean) + '</b><span>' + num(v.mean) + ' ±' + sdD(v.mean, v.sd, 1) + '</span></div></div></div>';
    }).reverse().join('');
    var v0 = r.versions[0];
    // another deck of the same owner with this name or commander, never seen in the same game: offer to merge
    var xk = deckKeys(d), gamesOf = function (id) { return res.deck[id] ? res.deck[id].games : 0; };
    var dupOf = d.ownerId ? Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (o) {
      return o.id !== d.id && !o.anon && o.ownerId === d.ownerId && !(d.notDup || {})[o.id] && deckKeys(o).some(function (dk) { return xk.some(function (k) { return dk === k || dk.indexOf(k) >= 0 || k.indexOf(dk) >= 0; }); }) &&
        !db.games.some(function (g) { return g.seats.some(function (s) { return s.d === d.id; }) && g.seats.some(function (s) { return s.d === o.id; }); });
    }).sort(function (a, b) { return gamesOf(b.id) - gamesOf(a.id); })[0] : null;
    var dupNote = dupOf ? '<div class="note dup-note">Possibly the same deck as <b>' + esc(dupOf.name) + '</b>' + (dupOf.retired ? ' (retired)' : '') + ', ' + gamesOf(dupOf.id) + (gamesOf(dupOf.id) === 1 ? ' game' : ' games') + '. If so, merge them so their games count together.<div class="chips" style="margin-top:8px"><button class="chip on" data-act="open" data-name="mergedeck" data-id="' + d.id + '">Merge\u2026</button><button class="chip" data-act="notDup" data-id="' + d.id + '" data-o="' + dupOf.id + '">They\u2019re different</button></div></div>' : '';
    var recent = recentCards(function (g) { return g.seats.some(function (s) { return s.d === d.id; }); }, 3);
    return { title: esc(d.name), back: true, body: (ui.mergeUndo && ui.mergeUndo.y === d.id ? '<div class="undo-row"><span class="grow">' + esc(ui.mergeUndo.msg) + '.</span><button class="btn sec small" data-act="mergeUndo">Undo</button></div>' : '') + dupNote + deckArt(d, 'art-banner') +
      (cmdrText(d) ? '<div class="muted" style="margin-top:-4px">' + esc(cmdrText(d)) + '</div>' : '') +
      '<div class="big-label">' + lab(r.mean) + '</div>' +
      '<div class="muted">' + num(r.mean) + ' \u00b1' + sdD(r.mean, r.sd) + ' \u00b7 confidence: ' + conf(r.sd) + '</div>' +
      '<div style="margin:8px 0 2px">' + estStatus(d, res) + (typeof d.declared === 'number' ? ' <span class="pill">Playgroup: Bracket ' + d.declared + '</span>' : '') + '</div>' +
      (d.needsSeed ? '<div class="small muted">Assumed from ' + (WHY[(res.seeds.__why || {})[d.id]] || 'defaults') + '.</div><button class="btn small" data-act="open" data-name="editdeck" data-id="' + d.id + '">Estimate this deck</button>' : '') +
      '<div style="margin-top:10px">' + rangeBar(r.mean, r.sd, true) + '</div>' +
      '<div class="stats"><div class="stat"><b>' + r.games + '</b><span>games</span></div><div class="stat"><b>' + r.wins + '</b><span>wins</span></div><div class="stat"><b>' + (r.games ? Math.round(100 * r.wins / r.games) + '%' : '–') + '</b><span>win rate</span></div></div>' +
      (function () { var m = mullStats(function (s) { return s.d === d.id; }), all = mullStats(function () { return true; }); return m.n >= 3 ? '<p class="small muted">Mulligans: went past the free mulligan ' + m.m2 + ' of the ' + m.n + ' times this deck mulliganed (everyone: ' + Math.round(100 * all.deep) + '%).</p>' : ''; })() +
      '<p class="small muted">Owner: ' + (d.ownerId ? '<button class="small" style="color:var(--accent)" data-act="open" data-name="player" data-id="' + d.ownerId + '">' + esc(pName(d.ownerId)) + '</button>' : 'none') + '</p>' +
      '<button class="btn" data-act="open" data-name="update" data-id="' + d.id + '">Log a deck update</button>' +
      '<h2>Versions</h2>' + vers +
      '<div class="card"><div class="row"><div class="grow"><div class="name">Original build</div><div class="sub">Rating of the deck before any logged update</div></div><div class="rate"><b>' + lab(v0.mean) + '</b><span>' + num(v0.mean) + ' ±' + sdD(v0.mean, v0.sd, 1) + '</span></div></div></div>' +
      (d.needsSeed ? '<div class="card"><div class="row"><div class="grow"><div class="name">Not estimated by you</div><div class="sub">Starting point assumed from ' + (WHY[(res.seeds.__why || {})[d.id]] || 'defaults') + '</div></div><div class="rate"><b>' + lab(res.seeds[d.id]) + '</b><span>' + num(res.seeds[d.id]) + '</span></div></div></div>' :
      '<div class="card"><div class="row"><div class="grow"><div class="name">Your estimate</div><div class="sub">' + estConf(d) + ' \u00b7 the starting point before results' + estDateText(d) + '</div></div><div class="rate"><b>' + seedLabel(toD(d.seed)) + '</b><span>' + num(d.seed) + '</span></div></div></div>') +
      lazyChart('deck', d.id, function () { return deckChart(d); }) +
      (recent ? '<h2>Recent games</h2>' + recent + (r.games > 3 ? '<button class="btn sec" data-act="gamesFor" data-d="' + d.id + '" data-title="' + esc(d.name) + '">All ' + r.games + ' games</button>' : '') : '') +
      '<button class="btn sec" data-act="open" data-name="editdeck" data-id="' + d.id + '">Edit deck</button>' };
  };

  function updateShift(cards, dir, goal, est, s) {
    if (goal != null) return (goal - est) * Math.min(s.goalMaxFrac, cards / s.goalFullCards);
    var d = dir === 'up' ? 1 : dir === 'down' ? -1 : 0;
    return d * Math.min(cards * s.shiftPerCard, s.shiftCap);
  }

  function updateNote(d) {
    var s = S(), est = F().deck[d.id].mean;
    var cards = Math.max(1, parseInt(form.cards, 10) || 1), goal = form.goalOn ? fromD(seedFromForm()) : null;
    var nudge = updateShift(cards, form.dir, goal, est, s), vol = s.volBase + s.volPerCard * cards;
    return 'Rating nudge: <b>' + (nudge >= 0 ? '+' : '−') + Math.abs(nudge).toFixed(2) + '</b> brackets' + (goal != null ? ' (partway to ' + lab(goal) + '; an intention is not a result, so games decide the rest)' : '') + '. Added uncertainty: <b>±' + vol.toFixed(2) + '</b>.';
  }

  V.update = function () {
    var d = db.decks[route.id]; if (!d) return notFound();
    var s = S(), est = F().deck[d.id].mean;
    if (form.cards == null) { form.cards = 10; form.dir = 'same'; form.date = today(); form.goalOn = false; seedToForm(est); form.exact = null; form.half = null; }
    var intent = form.goalOn
      ? '<label>Where are you aiming for it to land?</label>' + seedChips() +
        '<button class="btn sec small" data-act="toggleGoal">Never mind, just say stronger or weaker</button>'
      : '<label>What was the intent?</label><div class="seg">' +
        [['same', 'Same level'], ['up', 'Stronger'], ['down', 'Weaker']].map(function (o) { return '<button class="' + (form.dir === o[0] ? 'on' : '') + '" data-act="setDir" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        '<button class="btn sec small" data-act="toggleGoal">Set a target level instead</button>';
    return { title: 'Deck update', back: true, body:
      '<p class="muted">' + esc(d.name) + ' is currently <b>' + lab(est) + '</b>. Most tuning keeps a deck at the same level, so by default the rating barely moves and the app just becomes a little less sure until new games come in.</p>' +
      '<label>Cards changed</label><input type="number" inputmode="numeric" min="1" max="99" data-f="cards" value="' + esc(form.cards) + '">' + intent +
      '<label>Date</label><input type="date" data-f="date" value="' + esc(form.date) + '">' +
      '<div class="note" id="upnote">' + updateNote(d) + '</div>' +
      '<button class="btn" data-act="saveUpdate" data-id="' + d.id + '">Save update</button>' };
  };

  V.newdeck = function () {
    if (form.sb == null) { form.sb = 3; form.st = 1; form.owner = route.owner || myId() || ''; form.name = ''; form.commander = ''; form.conf = 'fair'; }
    loadCommanders();
    var players = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon && !p.retired; });
    if (!players.length) return { title: 'New deck', back: true, body: '<div class="empty">Add a player first.</div><button class="btn" data-act="open" data-name="newplayer">New player</button>' };
    return { title: 'New deck', back: true, body:
      '<label>Deck name</label><input type="text" data-f="name" data-cmd="1" data-autofocus value="' + esc(form.name) + '" placeholder="Commander or nickname" autocomplete="off">' + suggestBox('name') +
      '<label>Commander (optional)</label><input type="text" data-f="commander" data-cmd="1" value="' + esc(form.commander || '') + '" placeholder="Start typing to search" autocomplete="off">' + suggestBox('commander') +
      '<label>Owner</label><select data-f="owner">' + players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === form.owner ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' +
      seedBlock(null) +
      '<p class="small muted">It is only a starting point; results override it over time, faster the less sure you are.</p>' +
      '<button class="btn" data-act="saveNewDeck">Add deck</button>' };
  };

  // ---------------------------------------------------------------- duplicate decks and merging
  // a player already owning a deck with this name or commander (also matching Playgroup names and partner pairs)
  function deckKeys(d) { return [d.name, d.commander, d.pgName].filter(Boolean).map(cmdNorm).filter(function (k) { return k.length >= 4; }); }
  function findDupDeck(ownerId, name, commander) {
    if (!ownerId || ownerId === 'guest') return null;
    var keys = [name, commander].filter(Boolean).map(cmdNorm).filter(function (k) { return k.length >= 4; });
    if (!keys.length) return null;
    var res = F(), games = function (d) { return res.deck[d.id] ? res.deck[d.id].games : 0; };
    var hits = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) {
      return !d.anon && d.ownerId === ownerId && deckKeys(d).some(function (dk) { return keys.some(function (k) { return dk === k || dk.indexOf(k) >= 0 || k.indexOf(dk) >= 0; }); });
    }).sort(function (a, b) { return games(b) - games(a); });
    return hits[0] || null;
  }
  function dupQuestion(d) {
    var g = F().deck[d.id] ? F().deck[d.id].games : 0;
    return pName(d.ownerId) + ' already has “' + d.name + '”' + (d.pgName && cmdNorm(d.pgName) !== cmdNorm(d.name) ? ' (' + d.pgName + ')' : '') + (d.retired ? ', retired,' : '') + ' with ' + g + (g === 1 ? ' game' : ' games') + '.\n\nUse that deck instead? Cancel makes a new one.';
  }
  V.mergedeck = function () {
    var x = db.decks[route.id]; if (!x) return notFound();
    var res = F(), games = function (d) { return res.deck[d.id] ? res.deck[d.id].games : 0; };
    var all = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return !d.anon && d.id !== x.id && matches('mergeD', d.name + ' ' + (d.commander || '') + ' ' + (d.pgName || '') + ' ' + (d.ownerId ? pName(d.ownerId) : '')); });
    // decks sharing a name or commander with this one come first: they're the likely duplicates
    var xk = deckKeys(x), alike = function (d) { return deckKeys(d).some(function (dk) { return xk.some(function (k) { return dk === k || dk.indexOf(k) >= 0 || k.indexOf(dk) >= 0; }); }); };
    var likely = all.filter(alike).sort(function (a, b) { return (b.ownerId === x.ownerId) - (a.ownerId === x.ownerId) || games(b) - games(a); });
    var same = all.filter(function (d) { return likely.indexOf(d) < 0 && d.ownerId && d.ownerId === x.ownerId; }).sort(function (a, b) { return games(b) - games(a); });
    var other = all.filter(function (d) { return likely.indexOf(d) < 0 && same.indexOf(d) < 0; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var item = function (d) { return '<button class="card" data-act="mergeInto" data-id="' + d.id + '"><div class="row">' + deckArt(d) + '<div class="grow"><div class="name">' + esc(d.name) + (d.retired ? ' <span class="pill">retired</span>' : '') + '</div><div class="sub">' + esc([d.pgName && cmdNorm(d.pgName) !== cmdNorm(d.name) ? d.pgName : '', d.ownerId ? pName(d.ownerId) : 'no owner', games(d) + (games(d) === 1 ? ' game' : ' games')].filter(Boolean).join(' · ')) + '</div></div></div></button>'; };
    return { title: 'Merge deck', back: true, body:
      '<p class="small muted">If “' + esc(x.name) + '” is really the same deck as another one (made twice, or imported under a different name), merge it in. Its ' + games(x) + (games(x) === 1 ? ' game' : ' games') + ', feel taps and logged updates move across, and it is removed. The deck you pick keeps its own estimate (or takes this one’s if it has none).</p>' +
      searchBox('mergeD', 'Search decks or owners') +
      (likely.length ? '<h2>Likely the same deck</h2>' + likely.map(item).join('') : '') +
      (same.length ? '<h2>' + esc(x.ownerId ? pName(x.ownerId) + '’s other decks' : 'Decks') + '</h2>' + same.map(item).join('') : '') +
      (other.length ? '<h2>' + (same.length ? 'Other decks' : 'Decks') + '</h2>' + other.slice(0, 60).map(item).join('') + (other.length > 60 ? '<p class="small muted">Search to see more.</p>' : '') : '') };
  };

  V.editdeck = function () {
    var d = db.decks[route.id]; if (!d) return notFound();
    if (form.name == null) { form.name = d.name; form.commander = d.commander || ''; form.owner = d.ownerId || ''; seedToForm(d.needsSeed ? F().seeds[d.id] : d.seed); form.conf = d.needsSeed ? 'rough' : (d.conf || 'fair'); form.sdx = !d.needsSeed && typeof d.seedSd === 'number' ? d.seedSd * slopeD(d.seed) : null; form.origSd = d.seedSd; form.origSdDisp = form.sdx; if (d.needsSeed) { form.exact = null; form.half = null; } form.adv = typeof form.exact === 'number' || typeof form.sdx === 'number'; form.seedTouched = false; }
    var players = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon; });
    var games = F().deck[d.id].games;
    return { title: 'Edit deck', back: true, body:
      '<label>Deck name</label><input type="text" data-f="name" data-cmd="1" value="' + esc(form.name) + '" autocomplete="off">' + suggestBox('name') +
      '<label>Commander (optional)</label><input type="text" data-f="commander" data-cmd="1" value="' + esc(form.commander || '') + '" placeholder="Start typing to search" autocomplete="off">' + suggestBox('commander') +
      '<label>Owner</label><select data-f="owner"><option value="">No owner</option>' + players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === form.owner ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' +
      (d.needsSeed ? '<div class="note">Not estimated yet: currently assumed ' + lab(F().seeds[d.id]) + ' (' + (WHY[(F().seeds.__why || {})[d.id]] || '') + '). Pick a bracket below to make it your estimate; leave it alone to keep it a placeholder.</div>' : '') +
      seedBlock(d.id) +
      '<p class="small muted">Changing this only changes where the rating starts from. Game results are kept.' + (games > 0 ? ' Only change it for something new you have learned about the deck, such as seeing the list, never because of how games went. For card changes, use Log a deck update.' : '') + '</p>' +
      '<button class="btn" data-act="saveEditDeck" data-id="' + d.id + '">Save</button>' +
      '<button class="btn sec" data-act="toggleRetire" data-kind="deck" data-id="' + d.id + '">' + (d.retired ? 'Bring back from retirement' : 'Retire deck (hide from pickers)') + '</button>' +
      '<button class="btn sec" data-act="open" data-name="mergedeck" data-id="' + d.id + '">Merge into another deck\u2026</button>' +
      (games === 0 ? '<button class="btn danger" data-act="deleteDeck" data-id="' + d.id + '">Delete deck</button>' : '<p class="small muted">This deck has games logged, so it can be retired but not deleted.</p>') };
  };

  V.players = function () {
    var res = F();
    var lp = lastPlayed();
    var list = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon; });
    var ctl = listCtl('playerCtl', { defaultSort: 'rating', sorts: [['rating', 'Skill'], ['games', 'Games'], ['recent', 'Recent'], ['name', 'A–Z']] });
    var stats = function (p) { return res.player[p.id]; }, last = function (p) { return lp.p[p.id]; };
    list = sortBy('playerCtl', applyCtl('playerCtl', list, stats, last), stats, last, function (p) { return p.name; }, function (p) { return res.player[p.id].skill; })
      .filter(function (p) { return matches('players', p.name); });
    var guests = Object.keys(db.players).filter(function (k) { return db.players[k].anon; }).length + Object.keys(db.decks).filter(function (k) { return db.decks[k].anon; }).length;
    var cards = list.map(function (p) {
      var r = res.player[p.id], n = Object.keys(db.decks).filter(function (k) { return db.decks[k].ownerId === p.id && !db.decks[k].anon; }).length;
      return '<button class="card' + (p.retired ? ' dim' : '') + '" data-act="open" data-name="player" data-id="' + p.id + '"><div class="row"><div class="grow"><div class="name">' + esc(p.name) + (p.id === myId() ? '<span class="pill accent">you</span>' : '') + (p.retired ? '<span class="pill">retired</span>' : '') + '</div>' +
        '<div class="sub">' + n + ' deck' + (n === 1 ? '' : 's') + ' · ' + r.wins + ' won of ' + r.games + '</div></div>' +
        '<div class="rate"><b>' + sgn(r.skill) + '</b><span>skill ±' + r.sd.toFixed(1) + '</span></div></div></button>';
    }).join('');
    return { title: 'Players', right: '<button class="icon" data-act="open" data-name="newplayer" aria-label="New player">+</button>', body:
      searchBox('players', 'Search players') + ctl + (cards || '<div class="empty">No players match.</div>') +
      '<button class="btn sec" data-act="open" data-name="newplayer">New player</button>' +
      (guests ? '<button class="btn sec" data-act="open" data-name="guests">Guests and unknown decks (' + guests + ')</button>' : '') +
      '<p class="muted small">Skill is how much better (+) or worse (−) someone does than their decks alone would predict, in bracket steps. It needs a player to have used several decks to be pinned down.</p>' };
  };

  V.player = function () {
    var p = db.players[route.id]; if (!p) return notFound();
    var res = F(), r = res.player[p.id];
    var decks = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return d.ownerId === p.id && !d.anon; })
      .sort(function (a, b) { return res.deck[b.id].mean - res.deck[a.id].mean; });
    return { title: esc(p.name), back: true, body:
      '<div class="big-label">' + sgn(r.skill) + '</div><div class="muted">skill ±' + r.sd.toFixed(2) + ' brackets · confidence: ' + conf(r.sd) + '</div>' + '<div class="small muted">Starting estimate: ' + ((p.skill || 'avg') === 'avg' ? 'typical' : skillText(p) + ' than typical') + ' (' + confText(p.skillConf) + ')' + (typeof p.deckLevel === 'number' ? ' \u00b7 unestimated decks assumed ' + lab(p.deckLevel) : '') + '</div>' +
      '<div class="stats"><div class="stat"><b>' + r.games + '</b><span>games</span></div><div class="stat"><b>' + r.wins + '</b><span>wins</span></div><div class="stat"><b>' + decks.length + '</b><span>decks</span></div></div>' +
      lazyChart('player', p.id, function () { return playerChart(p); }) +
      '<h2>Decks</h2><p class="small muted" style="margin-top:-4px">' + decks.filter(function (d) { return !d.needsSeed; }).length + ' of ' + decks.length + ' estimated by you</p>' + (decks.map(function (d) {
        var dr = res.deck[d.id];
        return '<button class="card' + (d.retired ? ' dim' : '') + '" data-act="open" data-name="deck" data-id="' + d.id + '"><div class="row">' + deckArt(d) + '<div class="grow"><div class="name">' + esc(d.name) + '</div>' + (cmdrText(d) ? '<div class="sub">' + esc(cmdrText(d)) + '</div>' : '') + '<div class="sub">' + dr.wins + ' won of ' + dr.games + '</div><div style="margin-top:4px">' + estStatus(d, res) + '</div></div><div class="rate"><b>' + lab(dr.mean) + '</b><span>' + num(dr.mean) + '</span></div></div></button>';
      }).join('') || '<div class="muted small">No decks yet.</div>') +
      '<button class="btn" data-act="open" data-name="newdeck" data-owner="' + p.id + '">Add a deck for ' + esc(p.name) + '</button>' +
      (function () { var rc = recentCards(function (g) { return g.seats.some(function (s) { return s.p === p.id; }); }, 3); return rc ? '<h2>Recent games</h2>' + rc + (r.games > 3 ? '<button class="btn sec" data-act="gamesFor" data-p="' + p.id + '" data-title="' + esc(p.name) + '">All ' + r.games + ' games</button>' : '') : ''; })() +
      '<button class="btn sec" data-act="open" data-name="editplayer" data-id="' + p.id + '">Edit player</button>' };
  };

  V.newplayer = function () {
    return { title: 'New player', back: true, body:
      '<label>Name</label><input type="text" data-f="name" data-autofocus value="' + esc(form.name || '') + '" autocomplete="off">' + skillBlock() + deckLevelBlock() +
      '<button class="btn" data-act="saveNewPlayer">Add player</button>' };
  };

  V.editplayer = function () {
    var p = db.players[route.id]; if (!p) return notFound();
    if (form.name == null) { form.name = p.name; form.skill = p.skill || 'avg'; form.skillConf = p.skillConf || 'fair'; loadDeckLevel(p); }
    var owned = Object.keys(db.decks).some(function (k) { return db.decks[k].ownerId === p.id; });
    var games = F().player[p.id].games;
    return { title: 'Edit player', back: true, body:
      '<label>Name</label><input type="text" data-f="name" value="' + esc(form.name) + '" autocomplete="off">' + skillBlock() + deckLevelBlock() +
      '<button class="btn" data-act="saveEditPlayer" data-id="' + p.id + '">Save</button>' +
      (p.id === myId() ? '' : '<button class="btn sec" data-act="makeMe" data-id="' + p.id + '">This is me</button>') +
      '<button class="btn sec" data-act="toggleRetire" data-kind="player" data-id="' + p.id + '">' + (p.retired ? 'Bring back from retirement' : 'Retire player (hide from pickers)') + '</button>' +
      (!games && !owned ? '<button class="btn danger" data-act="deletePlayer" data-id="' + p.id + '">Delete player</button>' : '') };
  };

  V.guests = function () {
    var res = F();
    var gp = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return p.anon; });
    var gd = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return d.anon; });
    function first(test) { var g = db.games.filter(test).sort(function (a, b) { return gkey(a) < gkey(b) ? -1 : 1; })[0]; return g ? g.date : ''; }
    var pl = gp.map(function (p) {
      return '<div class="card"><div class="row"><div class="grow"><div class="name">Guest</div><div class="sub">first seen ' + esc(first(function (g) { return g.seats.some(function (s) { return s.p === p.id; }); })) + ' · ' + res.player[p.id].games + ' game' + '</div></div>' +
        '<button class="btn small" style="margin:0" data-act="open" data-name="promote" data-kind="player" data-id="' + p.id + '">Name them</button></div></div>';
    }).join('');
    var dl = gd.map(function (d) {
      return '<div class="card"><div class="row"><div class="grow"><div class="name">Unknown deck <span class="pill">' + lab(res.seeds[d.id]) + (d.autoSeed ? ' (table)' : '') + '</span></div><div class="sub">' + (d.ownerId ? esc(pName(d.ownerId)) + ' · ' : '') + esc(first(function (g) { return g.seats.some(function (s) { return s.d === d.id; }); })) + '</div></div>' +
        '<button class="btn small" style="margin:0" data-act="open" data-name="promote" data-kind="deck" data-id="' + d.id + '">Name it</button></div></div>';
    }).join('');
    return { title: 'Guests', back: true, body:
      '<p class="muted small">Guests and unknown decks are not rated; they just use your estimate. Name one to start tracking it, and its earlier games count.</p>' +
      (pl ? '<h2>Guest players</h2>' + pl : '') + (dl ? '<h2>Unknown decks</h2>' + dl : '') + (!pl && !dl ? '<div class="empty">None yet.</div>' : '') };
  };

  V.promote = function () {
    var kind = route.kind, ent = kind === 'player' ? db.players[route.id] : db.decks[route.id]; if (!ent) return notFound();
    if (form.name == null) { form.dlOn = false; form.dlb = 3; form.dlt = 1; form.skill = 'avg'; form.skillConf = 'fair'; form.name = ''; form.owner = (kind === 'deck' && ent.ownerId && db.players[ent.ownerId] && !db.players[ent.ownerId].anon) ? ent.ownerId : (myId() || ''); }
    var players = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon && !p.retired; });
    return { title: kind === 'player' ? 'Name this player' : 'Name this deck', back: true, body:
      '<label>Name</label><input type="text" data-f="name"' + (kind === 'deck' ? ' data-cmd="1"' : '') + ' data-autofocus value="' + esc(form.name) + '" autocomplete="off">' + (kind === 'deck' ? suggestBox('name') : '') +
      (kind === 'player' ? skillBlock() + deckLevelBlock() : '') +
      (kind === 'deck' ? '<p class="small muted">' + (ent.autoSeed ? 'It stays \u201cnot estimated\u201d (assumed to match the table) until you estimate it on its page.' : 'Your guess when you logged it (' + lab(ent.seed) + ') becomes a rough estimate; you can change it on its page.') + '</p>' : '') +
      (kind === 'deck' ? '<label>Owner</label><select data-f="owner">' + players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === form.owner ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' : '') +
      '<button class="btn" data-act="savePromote" data-kind="' + kind + '" data-id="' + route.id + '">Save</button>' };
  };



  // ---------------------------------------------------------------- list controls (sort + filters)
  function lastPlayed() {
    var lp = {}, ld = {}, order = db.games.slice().sort(function (a, b) { return gkey(a) < gkey(b) ? 1 : -1; });
    order.forEach(function (g, i) { g.seats.forEach(function (s) { if (lp[s.p] == null) lp[s.p] = { date: g.date, ago: i }; if (ld[s.d] == null) ld[s.d] = { date: g.date, ago: i }; }); });
    return { p: lp, d: ld, total: order.length };
  }
  function listCtl(key, opts) {
    var st = ui[key] = ui[key] || { sort: opts.defaultSort, min: 0, recent: 'all', retired: false };
    var h = '<div class="chips">' + opts.sorts.map(function (o) { return '<button class="chip' + (st.sort === o[0] ? ' on' : '') + '" data-act="ctl" data-k="' + key + '" data-f="sort" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>';
    if (st.open) {
      h += '<div class="chips">' + [[0, 'Any games'], [3, '3+ games'], [5, '5+ games'], [10, '10+ games']].map(function (o) { return '<button class="chip' + (st.min === o[0] ? ' on' : '') + '" data-act="ctl" data-k="' + key + '" data-f="min" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        '<div class="chips">' + [['all', 'Any time'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['g20', 'Last 20 games'], ['g50', 'Last 50 games']].map(function (o) { return '<button class="chip' + (st.recent === o[0] ? ' on' : '') + '" data-act="ctl" data-k="' + key + '" data-f="recent" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') +
        '<button class="chip' + (st.retired ? ' on' : '') + '" data-act="ctl" data-k="' + key + '" data-f="retired" data-v="' + (st.retired ? '0' : '1') + '">Show retired</button></div>';
    }
    var active = (st.min ? 1 : 0) + (st.recent !== 'all' ? 1 : 0) + (st.retired ? 1 : 0);
    h += '<button class="small muted" style="padding:2px 0 8px" data-act="ctl" data-k="' + key + '" data-f="open" data-v="' + (st.open ? '0' : '1') + '">' + (st.open ? 'Hide filters' : 'Filters') + (active ? ' (' + active + ' on)' : '') + ' ▾</button>';
    return h;
  }
  function applyCtl(key, list, getStats, getLast) {
    var st = ui[key]; if (!st) return list;
    var cutoff = null, agoMax = null;
    if (/^\d+$/.test(st.recent)) { var dt = new Date(Date.now() - (+st.recent) * 86400000); cutoff = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
    if (/^g\d+$/.test(st.recent)) agoMax = +st.recent.slice(1);
    return list.filter(function (x) {
      if (x.retired && !st.retired) return false;
      var r = getStats(x); if (r.games < st.min) return false;
      var lp = getLast(x);
      if (cutoff && !(lp && lp.date >= cutoff)) return false;
      if (agoMax != null && !(lp && lp.ago < agoMax)) return false;
      return true;
    });
  }
  function sortBy(key, list, getStats, getLast, nameOf, ratingOf) {
    var st = ui[key], s = st ? st.sort : 'rating';
    list.sort(function (a, b) {
      var ra = (a.retired ? 1 : 0) - (b.retired ? 1 : 0); if (ra) return ra;
      if (s === 'games') return getStats(b).games - getStats(a).games || ratingOf(b) - ratingOf(a);
      if (s === 'recent') { var la = getLast(a), lb = getLast(b); return ((la ? la.ago : 1e9) - (lb ? lb.ago : 1e9)) || ratingOf(b) - ratingOf(a); }
      if (s === 'name') return nameOf(a).localeCompare(nameOf(b));
      return ratingOf(b) - ratingOf(a);
    });
    return list;
  }


  // ---------------------------------------------------------------- charts (inline SVG, theme colours via CSS vars)
  function svgLine(series, opts) {
    // series: [{x, y, lo, hi}] in data units; opts: {w,h,ymin,ymax,yticks:[{v,label}],xlabels:[{i,label}]}
    var w = opts.w || 320, h = opts.h || 150, pl = 30, pr = 8, pt = 8, pb = 20;
    var n = series.length; if (!n) return '';
    var ymin = opts.ymin, ymax = opts.ymax;
    var X = function (i) { return pl + (n === 1 ? (w - pl - pr) / 2 : (w - pl - pr) * i / (n - 1)); };
    var Y = function (v) { return pt + (h - pt - pb) * (1 - (v - ymin) / (ymax - ymin)); };
    var band = series.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(Math.min(ymax, p.hi)).toFixed(1); }).join(' ') +
      series.slice().reverse().map(function (p, j) { var i = n - 1 - j; return 'L' + X(i).toFixed(1) + ',' + Y(Math.max(ymin, p.lo)).toFixed(1); }).join(' ') + 'Z';
    var line = series.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(p.y).toFixed(1); }).join(' ');
    var grid = (opts.yticks || []).map(function (t) { return '<line x1="' + pl + '" x2="' + (w - pr) + '" y1="' + Y(t.v).toFixed(1) + '" y2="' + Y(t.v).toFixed(1) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (pl - 4) + '" y="' + (Y(t.v) + 3).toFixed(1) + '" font-size="9" fill="var(--muted)" text-anchor="end">' + t.label + '</text>'; }).join('');
    var xl = (opts.xlabels || []).map(function (t) { return '<text x="' + X(t.i).toFixed(1) + '" y="' + (h - 6) + '" font-size="9" fill="var(--muted)" text-anchor="middle">' + esc(t.label) + '</text>'; }).join('');
    var dots = series.map(function (p, i) { return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="2.5" fill="' + (p.won ? 'var(--good)' : 'var(--accent)') + '"/>'; }).join('');
    var scrub = series.some(function (p) { return p.t; }) ? ' data-scrub="' + esc(JSON.stringify(series.map(function (p, i) { return { x: +X(i).toFixed(1), y: +Y(p.y).toFixed(1), t: p.t || '', g: p.gid || '' }; }))) + '" data-top="' + pt + '" data-bottom="' + (h - pb) + '"' : '';
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" style="display:block;overflow:visible"' + scrub + '>' + grid + '<path d="' + band + '" fill="var(--accent)" opacity=".18"/><path d="' + line + '" fill="none" stroke="var(--accent)" stroke-width="2"/>' + dots + xl + (scrub ? '<g class="scrub-mark"></g>' : '') + '</svg>';
  }
  function svgBars(rows, opts) {
    // rows: [{label, value, value2?, text}] value in [0,1] (or scaled by opts.max)
    var max = opts && opts.max || 1, w = 320, bh = 22, gap = 8, lw = 92, h = rows.length * (bh + gap);
    var out = rows.map(function (r, i) {
      var y = i * (bh + gap), bw = (w - lw - 50) * Math.min(1, r.value / max);
      var m2 = r.value2 != null ? '<line x1="' + (lw + (w - lw - 50) * Math.min(1, r.value2 / max)).toFixed(1) + '" x2="' + (lw + (w - lw - 50) * Math.min(1, r.value2 / max)).toFixed(1) + '" y1="' + (y - 2) + '" y2="' + (y + bh + 2) + '" stroke="var(--text)" stroke-width="2" stroke-dasharray="3 2"/>' : '';
      return '<text x="' + (lw - 6) + '" y="' + (y + bh / 2 + 3) + '" font-size="11" fill="var(--text)" text-anchor="end">' + esc(r.label) + '</text><rect x="' + lw + '" y="' + y + '" width="' + (w - lw - 50) + '" height="' + bh + '" rx="5" fill="var(--card2)"/><rect x="' + lw + '" y="' + y + '" width="' + bw.toFixed(1) + '" height="' + bh + '" rx="5" fill="var(--accent)"/>' + m2 + '<text x="' + (w - 44) + '" y="' + (y + bh / 2 + 3) + '" font-size="11" fill="var(--muted)">' + esc(r.text) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" style="display:block;overflow:visible">' + out + '</svg>';
  }
  // Rating of one deck or player after each of their games, fitted on the games up to that point.
  var histCache = {};
  function ratingHistory(kind, id) {
    var key = kind + ':' + id + '|' + db.rev; if (histCache[key]) return histCache[key];
    var order = db.games.slice().sort(function (a, b) { return gkey(a) < gkey(b) ? -1 : 1; });
    var out = [], seen = [], full = F();
    order.forEach(function (g) {
      seen.push(g);
      var i = g.seats.findIndex(function (s) { return kind === 'deck' ? s.d === id : s.p === id; }); if (i < 0) return;
      var r = E.fit({ settings: db.settings, players: db.players, decks: db.decks, games: seen }, full, { quick: true });
      var x = kind === 'deck' ? r.deck[id] : r.player[id];
      var v = kind === 'deck' ? x.mean : x.skill;
      out.push({ x: g.date, y: v, lo: v - x.sd, hi: v + x.sd, won: g.winner === i, gid: g.id });
    });
    histCache = {}; histCache[key] = out; return out;
  }
  function deckHistory(id) { return ratingHistory('deck', id); }
  // History charts refit the ratings once per game, which takes a moment for regulars. Draw the page first
  // and fill the chart in straight after (instantly once cached), unless you have already moved on.
  // The placeholder is the chart's exact frame (same title, same-shaped empty chart, same caption), so nothing
  // below it moves when the chart arrives; with fewer than two games there is no chart and no placeholder.
  var CHART_TEXT = {
    player: ['Skill over time', 'Skill after each game, as the app would have rated it then, in bracket steps above or below a typical player. Green dots are wins; the band is one standard deviation.'],
    deck: ['Rating over time', 'Rating after each game, as the app would have rated it then. Green dots are wins; the band is one standard deviation.']
  };
  var chartRange = (function () { try { return localStorage.getItem('deckledger.chartRange') || '25'; } catch (e) { return '25'; } })();
  function chartFrame(kind, inner, total) {
    var chips = total > 10 ? '<div class="chart-range">' + [['10', 'Last 10'], ['25', 'Last 25'], ['all', 'All']].filter(function (o) { return o[0] === 'all' || +o[0] < total; }).map(function (o) { return '<button class="' + (rangeFor(total) === o[0] ? 'on' : '') + '" data-act="chartRange" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' : '';
    return '<h2>' + CHART_TEXT[kind][0] + '</h2><div class="card">' + chips + inner +
      '<div class="scrub-out small muted">Touch or drag across the chart to read a game.</div>' +
      '<div class="small muted" style="margin-top:2px">' + CHART_TEXT[kind][1] + '</div></div>';
  }
  function rangeFor(total) { return chartRange !== 'all' && +chartRange < total ? chartRange : 'all'; }
  // Build the series for a history chart: your starting point, then a point per game; with a range, only the last N games.
  function historySeries(hs, start, label) {
    var total = hs.length, rg = rangeFor(total), shown = rg === 'all' ? hs : hs.slice(-(+rg));
    var pts = shown.map(function (q, k) { var n = total - shown.length + k + 1; return Object.assign({}, q, { t: 'Game ' + n + ' of ' + total + ' \u00b7 ' + q.x + ' \u00b7 ' + (q.won ? 'won' : 'lost') + ' \u00b7 ' + label(q) }); });
    return rg === 'all' ? [Object.assign({}, start, { t: 'Starting point \u00b7 ' + label(start) })].concat(pts) : pts;
  }
  function chartXLabels(series) {
    var xl = [{ i: 0, label: series[0].x === 'start' ? 'start' : series[0].x.slice(5) }, { i: series.length - 1, label: series[series.length - 1].x.slice(5) }];
    if (series.length > 6) xl.splice(1, 0, { i: Math.floor(series.length / 2), label: series[Math.floor(series.length / 2)].x.slice(5) });
    return xl;
  }
  function lazyChart(kind, id, make) {
    var n = db.games.filter(function (g) { return g.seats.some(function (s) { return kind === 'player' ? s.p === id : s.d === id; }); }).length;
    if (n < 2) return '';
    if (histCache[kind + ':' + id + '|' + db.rev]) return make();
    var el = 'lazy-' + kind + '-' + id, at = route;
    setTimeout(function () { if (route !== at) return; var t = document.getElementById(el); if (t) t.outerHTML = make(); }, 30);
    return '<div id="' + el + '">' + chartFrame(kind, '<svg viewBox="0 0 320 150" width="100%" style="display:block;overflow:visible"><text x="160" y="80" text-anchor="middle" font-size="12" fill="currentColor" opacity="0.5">Drawing the chart\u2026</text></svg>', n) + '</div>';
  }
  function playerChart(p) {
    var hs = ratingHistory('player', p.id); if (hs.length < 2) return '';
    var start = (E.SKILL_TIERS[p.skill || 'avg'] || 0);
    var series = historySeries(hs, { x: 'start', y: start, lo: start, hi: start, won: false }, function (q) { return 'skill ' + sgn(q.y) + (q.hi > q.lo ? ' \u00b1' + ((q.hi - q.lo) / 2).toFixed(2) : ''); });
    var lo = Math.min.apply(null, series.map(function (q) { return q.lo; })), hi = Math.max.apply(null, series.map(function (q) { return q.hi; }));
    var ymin = Math.floor(lo * 2) / 2 - 0.25, ymax = Math.ceil(hi * 2) / 2 + 0.25;
    var ticks = []; for (var t = Math.ceil(ymin * 2) / 2; t <= ymax; t += 0.5) ticks.push({ v: t, label: (t > 0 ? '+' : t < 0 ? '−' : '') + Math.abs(t).toFixed(1) });
    return chartFrame('player', svgLine(series, { w: 320, h: 150, ymin: ymin, ymax: ymax, yticks: ticks, xlabels: chartXLabels(series) }), hs.length);
  }
  function deckChart(d) {
    var hs = deckHistory(d.id); if (hs.length < 2) return '';
    hs = hs.map(function (q) { return Object.assign({}, q, { y: toD(q.y), lo: toD(q.lo), hi: toD(q.hi) }); }); // plotted on the shown scale
    var sv = toD(d.needsSeed ? F().seeds[d.id] : d.seed);
    var seed = { x: 'start', y: sv, lo: sv, hi: sv, won: false };
    var series = historySeries(hs, seed, function (q) { return E.labelFor(q.y) + ' ' + q.y.toFixed(2) + (q.hi > q.lo ? ' \u00b1' + ((q.hi - q.lo) / 2).toFixed(2) : ''); });
    var lo = Math.min.apply(null, series.map(function (p) { return p.lo; })), hi = Math.max.apply(null, series.map(function (p) { return p.hi; }));
    var ymin = Math.max(1, Math.floor(lo * 2) / 2 - 0.25), ymax = Math.min(6, Math.ceil(hi * 2) / 2 + 0.25);
    var ticks = []; for (var b = Math.ceil(ymin); b <= Math.floor(ymax); b++) ticks.push({ v: b, label: 'B' + b });
    return chartFrame('deck', svgLine(series, { w: 320, h: 150, ymin: ymin, ymax: ymax, yticks: ticks, xlabels: chartXLabels(series) }), hs.length);
  }

  // ---------------------------------------------------------------- stats screen
  var looCache = null;
  function statsGames() {
    var me = myId(), scope = ui.statsScope || 'mine';
    return scope === 'mine' && me ? db.games.filter(function (g) { return g.seats.some(function (s) { return s.p === me; }); }) : db.games;
  }
  function leaveOneOut() {
    var key = db.rev + '|' + (ui.statsScope || 'mine');
    if (looCache && looCache.key === key) return looCache.rows;
    var full = F(), rows = [];
    statsGames().forEach(function (g) {
      var res = E.fit({ settings: db.settings, players: db.players, decks: db.decks, games: db.games.filter(function (x) { return x.id !== g.id; }) }, full, { quick: true });
      var pr = E.predict(res, db, g.seats, full.seeds);
      g.seats.forEach(function (st, i) { rows.push({ p: pr[i], won: i === g.winner ? 1 : 0, n: g.seats.length, gid: g.id, player: st.p, deck: st.d }); });
    });
    looCache = { key: key, rows: rows };
    return rows;
  }
  // Mulligans: of the seats that took at least one, how often they went past the free one (to 6 cards or fewer).
  // Games where nobody mulliganed can't be told apart from games where mulligans weren't recorded, so this
  // share is the honest measure; an overall "how often" rate would be inflated.
  function mullStats(keep) {
    var m1 = 0, m2 = 0;
    db.games.forEach(function (g) { g.seats.forEach(function (s) { if (!(s.mull > 0) || !keep(s)) return; if (s.mull >= 2) m2++; else m1++; }); });
    return { m1: m1, m2: m2, n: m1 + m2, deep: m1 + m2 ? m2 / (m1 + m2) : null };
  }
  function mullCard() {
    var all = mullStats(function () { return true; }); if (all.n < 10) return '';
    var rows = Object.keys(db.players).filter(function (id) { return !db.players[id].anon; }).map(function (id) { var m = mullStats(function (s) { return s.p === id; }); m.id = id; return m; })
      .filter(function (m) { return m.n >= 5; }).sort(function (a, b) { return b.deep - a.deep; }).slice(0, 10)
      .map(function (m) { return { label: pName(m.id), value: m.deep, value2: all.deep, text: m.m2 + ' of ' + m.n }; });
    if (!rows.length) return '';
    return '<h2>Mulligans</h2><div class="card">' + svgBars(rows, { max: 1 }) +
      '<div class="small muted" style="margin-top:6px">Of the times each player mulliganed, how often they went past the free mulligan to six cards or fewer. Dashed line: everyone (' + Math.round(100 * all.deep) + '%). Games where nobody mulliganed are left out, because they can\u2019t be told apart from games where mulligans weren\u2019t recorded.</div></div>';
  }
  // Close calls: how your marginal keeps and ships went, against what the app expected from the players and
  // decks alone (no mulligan allowance), as an odds multiplier. A 6-card hand's multiplier is the bar a marginal
  // 7 has to beat: if close keeps do better than your 6-card games, keeping them is right, and the reverse.
  function oddsMult(rows) {
    var w = 0, v = 0; rows.forEach(function (r) { w += r[1]; v += r[0] * (1 - r[0]); });
    var f = function (m) { var t = 0; rows.forEach(function (r) { t += r[0] * m / (1 - r[0] + r[0] * m); }); return t; };
    var solve = function (t) { var lo = 1e-3, hi = 1e3; for (var i = 0; i < 60; i++) { var mid = Math.sqrt(lo * hi); if (f(mid) < t) lo = mid; else hi = mid; } return Math.sqrt(lo * hi); };
    var sd = Math.sqrt(v), e = 0; rows.forEach(function (r) { e += r[0]; });
    return { n: rows.length, w: w, e: e, m: solve(Math.max(w, 0.3)), lo: solve(Math.max(w - 1.96 * sd, 0.1)), hi: w + 1.96 * sd >= rows.length - 0.05 ? Infinity : solve(w + 1.96 * sd) };
  }
  function closeCard(res) {
    var me = myId(); if (!me) return '';
    var keep = [], ship = [], six = [], any = false;
    db.games.forEach(function (g) {
      var i = -1; g.seats.forEach(function (s, j) { if (s.p === me) i = j; }); if (i < 0) return;
      var s = g.seats[i]; if (s.closeKeep || s.closeShip) any = true;
      if (!(s.closeKeep || s.closeShip || s.mull >= 2)) return;
      var bare = g.seats.map(function (x) { return { p: x.p, d: x.d, first: x.first }; });
      var p = E.predict(res, db, bare)[i], row = [p, g.winner === i ? 1 : 0];
      if (s.closeKeep) keep.push(row); if (s.closeShip) ship.push(row); if (s.mull >= 2) six.push(row);
    });
    if (!any) return '';
    var fmt = function (n) { return n === Infinity ? 'more' : n >= 10 ? n.toFixed(0) : n.toFixed(2); };
    var line = function (label, rows, what) {
      if (!rows.length) return '<div class="row small" style="padding:5px 0"><span class="grow">' + label + '</span><span class="muted">none yet</span></div>';
      var o = oddsMult(rows), ok = o.n >= 5 && o.w > 0 && o.w < o.n; // all wins or all losses has no finite multiplier
      return '<div style="padding:5px 0"><div class="row small"><span class="grow">' + label + ' <span class="muted">· ' + o.n + ' ' + what + '</span></span><b>' + (ok ? '×' + fmt(o.m) : '<span class="muted">too few</span>') + '</b></div>' +
        '<div class="small muted">won ' + o.w + ', expected ' + o.e.toFixed(1) + (ok ? ' · rough range ×' + fmt(o.lo) + ' to ×' + fmt(o.hi) : '') + '</div></div>';
    };
    var few = Math.min(keep.length, ship.length) < 30;
    return '<h2>Close calls</h2><div class="card">' +
      line('Close keeps', keep, keep.length === 1 ? 'game' : 'games') + line('Close ships', ship, ship.length === 1 ? 'game' : 'games') + line('All your 6-card-or-fewer games', six, six.length === 1 ? 'game' : 'games') +
      '<div class="small muted" style="margin-top:6px">Your odds of winning compared with what the players and decks alone predict (×1 = as expected). A close keep is worth keeping if close keeps do better than going to six cards does' + (few ? '. With fewer than about 30 of each, the ranges are too wide to say' : '') + '.</div></div>';
  }
  // Where the games disagree most with your estimates (estimated decks with 5+ games).
  function estGapCard(res) {
    var rows = Object.keys(res.deck).filter(function (k) { var d = db.decks[k], r = res.deck[k]; return d && !d.anon && !d.needsSeed && !r.anon && r.games >= 5; })
      .map(function (k) { return { id: k, gap: res.deck[k].mean - db.decks[k].seed, sd: res.deck[k].sd, games: res.deck[k].games }; });
    if (rows.length < 3) return '';
    var within = rows.filter(function (r) { return Math.abs(r.gap) <= r.sd; }).length;
    var shown = rows.slice().sort(function (a, b) { return Math.abs(b.gap) - Math.abs(a.gap); }).slice(0, 10).sort(function (a, b) { return b.gap - a.gap; });
    var html = shown.map(function (r) {
      var half = Math.min(1, Math.abs(r.gap)) * 50, left = r.gap >= 0 ? 50 : 50 - half, own = db.decks[r.id].ownerId;
      return '<div style="padding:6px 0"><div class="row small"><span class="grow">' + dLink(r.id) + ' <span class="muted">\u00b7 ' + esc(own === myId() ? 'you' : pName(own)) + ' \u00b7 ' + r.games + ' games</span></span><b>' + (r.gap >= 0 ? '+' : '\u2212') + Math.abs(r.gap).toFixed(2) + '</b><span class="muted" style="width:52px;text-align:right">\u00b1' + r.sd.toFixed(2) + '</span></div>' +
        '<div style="position:relative;height:8px;background:var(--card2);border-radius:4px;margin-top:5px"><div style="position:absolute;top:0;bottom:0;left:' + left.toFixed(1) + '%;width:' + half.toFixed(1) + '%;background:' + (r.gap >= 0 ? 'var(--accent)' : 'var(--muted)') + ';border-radius:4px"></div><div style="position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:var(--text)"></div></div></div>';
    }).join('');
    return '<h2>Games versus your estimates</h2><div class="card"><div class="small" style="margin-bottom:4px">' + within + ' of ' + rows.length + ' decks with 5+ games are within their \u00b1 of your estimate.</div>' + html +
      '<div class="small muted" style="margin-top:6px">Current rating minus your estimate, in brackets; bars run to \u00b11. A gap inside its \u00b1 is normal. A big one is a reason to look at the decklist again, not to re-estimate from these results, which would count the same games twice.</div></div>';
  }
  // Fresh test: seats with an estimated deck, in games logged after that estimate was set. Your estimate alone
  // (deck held at the estimate; skills, luck and table size still learned) predicts them; no hindsight possible.
  var freshCache = null;
  function freshSeats() {
    var out = [];
    db.games.forEach(function (g) { g.seats.forEach(function (s, i) { var d = db.decks[s.d]; if (d && !d.anon && !d.needsSeed && d.seedSeq != null && g.seq >= d.seedSeq && (!d.seedDate || g.date >= d.seedDate)) out.push({ g: g, i: i, d: d }); }); });
    return out;
  }
  function freshCard(res) {
    var fr = freshSeats(), ng = {}; fr.forEach(function (x) { ng[x.g.id] = 1; }); var nGames = Object.keys(ng).length;
    var head = '<h2>Fresh test of your estimates</h2><div class="card">';
    if (nGames < 5) return head + '<div class="small muted">Every game logged after a deck\u2019s estimate was set tests that estimate fairly, because the result could not have influenced it. ' + nGames + ' such game' + (nGames === 1 ? '' : 's') + ' so far; results show from 5.</div></div>';
    if (!freshCache || freshCache.rev !== db.rev) {
      var pin = { settings: Object.assign({}, db.settings, { seedSd: 0.01, kappa: res.S.kappa, autoSpacing: false }), players: db.players, decks: db.decks, games: db.games }, full = E.fit(pin), pr = {};
      Object.keys(ng).forEach(function (gid) { var g = db.games.find(function (x) { return x.id === gid; }); var r = E.fit({ settings: pin.settings, players: db.players, decks: db.decks, games: db.games.filter(function (x) { return x.id !== gid; }) }, full, { quick: true }); pr[gid] = E.predict(r, pin, g.seats, full.seeds); });
      freshCache = { rev: db.rev, pr: pr };
    }
    var groups = [['Your decks', function (d) { return d.ownerId === myId(); }], ['Opponents\u2019 decks', function (d) { return d.ownerId !== myId(); }], ['Estimated B4 or higher', function (d) { return d.seed >= 4; }], ['Estimated B3', function (d) { return d.seed >= 3 && d.seed < 4; }], ['Estimated B2 or lower', function (d) { return d.seed < 3; }]];
    var rows = groups.map(function (gr) {
      var w = 0, e = 0, v = 0, n = 0;
      fr.forEach(function (x) { if (!gr[1](x.d)) return; var p = freshCache.pr[x.g.id][x.i]; n++; e += p; v += p * (1 - p); if (x.g.winner === x.i) w++; });
      if (!n) return '';
      var z = (w - e) / Math.sqrt(Math.max(v, 1e-9));
      return '<div class="row small" style="padding:5px 0"><span class="grow">' + gr[0] + ' <span class="muted">(' + n + ')</span></span><b>' + w + '</b><span class="muted" style="width:150px;text-align:right">won, vs ' + e.toFixed(1) + ' expected' + (Math.abs(z) >= 2 ? (z > 0 ? ' \u2191' : ' \u2193') : '') + '</span></div>';
    }).join('');
    return head + '<div class="small" style="margin-bottom:4px">' + nGames + ' games logged after the estimates in them were set.</div>' + rows +
      '<div class="small muted" style="margin-top:6px">Wins predicted from your estimates alone (the deck held at your estimate). An arrow marks a gap bigger than luck usually explains: \u2191 those decks are stronger than you estimated, \u2193 weaker. No arrows means your estimates are holding up.</div></div>';
  }
  function luckEx(fx) {
    function to(o) { var q = (1 / 3) * o; return Math.round(100 * q / (1 + q)); }
    var parts = [];
    if (fx.first) parts.push('going first turns a 25% chance into about ' + to(Math.exp(fx.first.v)) + '%');
    if (fx.mull2) parts.push('two or more mulligans turn it into about ' + to(Math.exp(fx.mull2.v)) + '%');
    return parts.length ? ' For example, ' + parts.join(', and ') + '.' : '';
  }
  function luckCard(res) {
    var fx = res.fx || {}, rows = [];
    function line(label, e, n) { var lo = Math.exp(e.v - e.sd), hi = Math.exp(e.v + e.sd); return '<div class="row small" style="padding:5px 0"><span class="grow">' + label + '</span><b>\u00d7' + Math.exp(e.v).toFixed(2) + '</b><span class="muted" style="width:120px;text-align:right">odds (' + lo.toFixed(2) + '\u2013' + hi.toFixed(2) + ')</span></div><div class="small muted" style="margin:-2px 0 4px">' + n + '</div>'; }
    var nf = db.games.filter(function (g) { return g.seats.some(function (s) { return s.first; }); }).length, nm = 0; db.games.forEach(function (g) { g.seats.forEach(function (s) { if (s.mull >= 2) nm++; }); });
    if (fx.first) rows.push(line('Going first', fx.first, 'from ' + nf + ' games that record it'));
    if (fx.mull2) rows.push(line('Two or more mulligans', fx.mull2, 'from ' + nm + ' seats that took them' + (res.mullRel ? '; excuses decks only, so each player\u2019s skill keeps their usual rate' : '')));
    var pt = res.podT, pod = [];
    function ex(t, fav, others) { var a = Math.pow(fav, t), b = others * Math.pow((1 - fav) / others, t); return Math.round(100 * a / (a + b)); }
    function pline(label, t, sdl, n, fav, others) {
      return '<div class="row small" style="padding:5px 0"><span class="grow">' + label + '</span><b>\u00d7' + t.toFixed(2) + '</b><span class="muted" style="width:120px;text-align:right">gaps (' + Math.exp(Math.log(t) - sdl).toFixed(2) + '\u2013' + Math.exp(Math.log(t) + sdl).toFixed(2) + ')</span></div>' +
        '<div class="small muted" style="margin:-2px 0 4px">from ' + n + ' games; a ' + Math.round(fav * 100) + '% favourite becomes about ' + ex(t, fav, others) + '%</div>';
    }
    if (pt && pt.n4 && isFinite(pt[4]) && isFinite(pt.sd4)) pod.push(pline('4-player pods', pt[4], pt.sd4, pt.n4, 0.5, 3));
    if (pt && pt.n5 && isFinite(pt[5]) && isFinite(pt.sd5)) pod.push(pline('5+ player pods', pt[5], pt.sd5, pt.n5, 0.4, 4));
    if (!pt && podBusy) pod.push('<div class="small muted">Learning how table size matters, in the background\u2026</div>');
    if (!rows.length && !pod.length) return '';
    return '<h2>What the app allows for</h2><div class="card">' + rows.join('') + pod.join('') +
      '<div class="small muted" style="margin-top:6px">' + (rows.length ? 'Luck is learned from your games, starting from \u201cno effect\u201d.' + luckEx(fx) + ' ' : '') +
      (pod.length ? 'Table size: in bigger pods the gaps between seats count for less, probably because the leader gets stopped more often. 3-player pods are the reference; the factor is learned by checking how well each big-pod game was predicted from all the others. ' : '') + 'Ranges are one standard deviation.</div></div>';
  }
  V.stats = function () {
    var me = myId(), res = F();
    if (!db.games.length) return { title: 'Stats', back: true, body: '<div class="empty">Log some games first.</div>' };
    var rows = leaveOneOut();
    // calibration buckets
    var edges = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.65, 0.8, 1.01], buckets = [];
    for (var b = 0; b < edges.length - 1; b++) {
      var inb = rows.filter(function (r) { return r.p >= edges[b] && r.p < edges[b + 1]; });
      if (!inb.length) continue;
      var pm = inb.reduce(function (a, r) { return a + r.p; }, 0) / inb.length, am = inb.reduce(function (a, r) { return a + r.won; }, 0) / inb.length;
      buckets.push({ label: Math.round(edges[b] * 100) + '–' + Math.round(Math.min(1, edges[b + 1]) * 100) + '%', value: am, value2: pm, text: Math.round(100 * am) + '% of ' + inb.length });
    }
    var ll = 0, llBase = 0, cnt = 0;
    statsGames().forEach(function (g) { var w = rows.filter(function (r) { return r.gid === g.id; }); var win = w.find(function (r) { return r.won; }); if (!win) return; ll -= Math.log(Math.max(1e-6, win.p)); llBase -= Math.log(1 / g.seats.length); cnt++; });
    var skill = cnt ? Math.round(100 * (1 - ll / llBase)) : 0;
    // pod size
    var pods = {};
    db.games.forEach(function (g) { var n = g.seats.length, i = g.seats.findIndex(function (s) { return s.p === me; }); if (i < 0) return; pods[n] = pods[n] || { g: 0, w: 0, e: 0 }; pods[n].g++; if (g.winner === i) pods[n].w++; var r = rows.find(function (x) { return x.gid === g.id && x.player === me; }); pods[n].e += r ? r.p : 1 / n; });
    var podRows = Object.keys(pods).sort().map(function (n) { var x = pods[n]; return { label: n + ' players', value: x.w / x.g, value2: x.e / x.g, text: x.w + '/' + x.g }; });
    // activity by month
    var months = {}; db.games.forEach(function (g) { var m = g.date.slice(0, 7); months[m] = (months[m] || 0) + 1; });
    var mk = Object.keys(months).sort(), mmax = Math.max.apply(null, mk.map(function (m) { return months[m]; }));
    var monthRows = mk.slice(-12).map(function (m) { return { label: m, value: months[m], text: String(months[m]) }; });
    // opponents
    var opp = {};
    db.games.forEach(function (g) { var i = g.seats.findIndex(function (s) { return s.p === me; }); if (i < 0) return; g.seats.forEach(function (s, j) { if (j === i) return; var pl = db.players[s.p]; if (!pl || pl.anon) return; opp[s.p] = opp[s.p] || { g: 0, me: 0, them: 0 }; opp[s.p].g++; if (g.winner === i) opp[s.p].me++; if (g.winner === j) opp[s.p].them++; }); });
    var oppRows = Object.keys(opp).sort(function (a, b) { return opp[b].g - opp[a].g; }).slice(0, 8).map(function (k) { var x = opp[k]; return '<div class="row small" style="padding:5px 0"><span class="grow">' + pLink(k) + '</span><span class="muted">' + x.g + ' games</span><span style="width:90px;text-align:right">you ' + x.me + ' · them ' + x.them + '</span></div>'; }).join('');
    return { title: 'Stats', back: true, body:
      (me ? '<div class="seg"><button class="' + ((ui.statsScope || 'mine') === 'mine' ? 'on' : '') + '" data-act="statsScope" data-v="mine">Games you played</button><button class="' + (ui.statsScope === 'all' ? 'on' : '') + '" data-act="statsScope" data-v="all">All games</button></div>' : '') +
      '<h2>How good are the predictions?</h2><div class="card">' + svgBars(buckets, { max: 1 }) +
      '<div class="small muted" style="margin-top:6px">Each game is predicted from all the <i>other</i> games, then checked against what happened. Bars: how often seats in that predicted range actually won. Dashed line: the average prediction. Bars near the dashes mean the percentages are honest.</div>' +
      '<div class="small" style="margin-top:8px">Prediction skill: <b>' + skill + '%</b> better than guessing equal chances, over ' + cnt + ' games' + (skill < 5 ? ' (not much yet; this needs more games)' : '') + '.</div>' +
      '<div class="small muted" style="margin-top:4px">' + ((ui.statsScope || 'mine') === 'mine' ? 'Scored on the games you played. Every game still helps the app learn; games you were not in are just harder to predict, because they are full of guests and decks you have not estimated.' : 'Includes games you were not in. These are full of guests and unestimated decks, so they score lower.') + '</div></div>' +
      luckCard(res) + freshCard(res) + estGapCard(res) + mullCard() + closeCard(res) +
      (podRows.length ? '<h2>Your win rate by pod size</h2><div class="card">' + svgBars(podRows, { max: 1 }) + '<div class="small muted" style="margin-top:6px">Dashed line: what the app expected given who was at the table.</div></div>' : '') +
      '<h2>Games per month</h2><div class="card">' + svgBars(monthRows, { max: mmax }) + '</div>' +
      (oppRows ? '<h2>Opponents</h2><div class="card">' + oppRows + '</div>' : '') };
  };
  function statsEntry() { return '<h2>Stats</h2><button class="btn sec" data-act="open" data-name="stats">Stats and prediction accuracy</button>'; }

  // ---------------------------------------------------------------- review estimates
  function reviewQueue() {
    var res = F(), me = myId(), f = ui.reviewFilter || 'mine';
    var sk = ui.reviewSkipped || {};
    var list = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return !d.anon && !d.retired && d.needsSeed && !d.reviewed && !sk[d.id]; });
    if (f === 'mine' && me) list = list.filter(function (d) { return d.ownerId === me; });
    if (f === 'seen5') list = list.filter(function (d) { return res.deck[d.id].games >= 5; });
    list.sort(function (a, b) { return res.deck[b.id].games - res.deck[a.id].games || a.name.localeCompare(b.name); });
    return list;
  }
  function reviewCount(f) { var keep = ui.reviewFilter; ui.reviewFilter = f; var n = reviewQueue().length; ui.reviewFilter = keep; return n; }

  V.review = function () {
    var res = F(), me = myId(), q = reviewQueue(), total = Object.keys(db.decks).filter(function (k) { var d = db.decks[k]; return !d.anon && !d.retired && d.needsSeed && !d.reviewed; }).length;
    var f = ui.reviewFilter || (me ? 'mine' : 'all');
    var chips = '<div class="chips">' + [['mine', 'My decks'], ['seen5', 'Seen 5+ times'], ['all', 'All']].map(function (o) {
      return '<button class="chip' + (f === o[0] ? ' on' : '') + '" data-act="reviewFilter" data-v="' + o[0] + '">' + o[1] + ' (' + reviewCount(o[0]) + ')</button>'; }).join('') + '</div>';
    if (!q.length) return { title: 'Review estimates', back: true, body: chips + (ui.reviewUndo ? '<button class="btn sec small" data-act="reviewUndo">Undo: ' + esc(ui.reviewUndo.label) + '</button>' : '') + '<div class="empty">' + (total ? 'Nothing left in this group.' : 'All decks have estimates.') + '</div>' + (total ? '<p class="small muted">' + total + ' deck' + (total === 1 ? '' : 's') + ' still unestimated in other groups. Unreviewed decks are assumed to match the table (your deck\u2019s estimate in that game), which is fine for opponents you rarely see.</p>' : '') };
    var d = q[0], r = res.deck[d.id];
    if (form.deckId !== d.id) { form = { deckId: d.id, sb: 3, st: 1, conf: 'rough' }; }
    return { title: 'Review estimates', back: true, body: chips +
      '<p class="small muted">' + q.length + ' to go in this group. Go from memory: what you thought of the deck before seeing any results.</p>' +
      '<div class="card"><div class="name" style="font-size:18px">' + esc(d.name) + '</div>' + (cmdrText(d) ? '<div class="sub">' + esc(cmdrText(d)) + '</div>' : '') + (typeof d.declared === 'number' ? '<div class="sub">Owner declares Bracket ' + d.declared + ' on Playgroup</div>' : '') + '<div class="sub">' + esc(d.ownerId ? pName(d.ownerId) : 'No owner') + ' · ' + r.games + ' game' + (r.games === 1 ? '' : 's') + ' logged</div></div>' +
      seedBlock() +
      '<button class="btn" data-act="reviewSave" data-id="' + d.id + '">Save and next</button>' +
      '<div class="row"><button class="btn sec small" data-act="reviewSkip" data-id="' + d.id + '">Skip for now</button><button class="btn sec small" data-act="reviewLeave" data-id="' + d.id + '">Leave as placeholder</button></div>' +
      (ui.reviewUndo ? '<button class="btn sec small" data-act="reviewUndo">Undo: ' + esc(ui.reviewUndo.label) + '</button>' : '') };
  };


  // ---------------------------------------------------------------- game page
  var withoutCache = {};
  // Ratings going into a game and coming out of it, as the app rated them at the time (only earlier games count),
  // so a game's "after" is the next game's "before" unless other games were logged in between.
  var chronoCache = {};
  function chronoFits(g) {
    var k = g.id + '|' + db.rev; if (chronoCache[k]) return chronoCache[k];
    var order = db.games.slice().sort(function (a, b) { return gkey(a) < gkey(b) ? -1 : 1; }), at = order.indexOf(g), full = F();
    var mk = function (games) { return E.fit({ settings: db.settings, players: db.players, decks: db.decks, games: games }, full, { quick: true }); };
    chronoCache = {}; chronoCache[k] = { before: mk(order.slice(0, at)), after: mk(order.slice(0, at + 1)) };
    return chronoCache[k];
  }
  function fmtDelta(after, before) { var r2 = function (n) { return parseFloat(n.toFixed(2)); }; var v = r2(r2(after) - r2(before)); // from the shown, rounded numbers so the change always matches them
    return '<span class="' + (v > 0 ? 'w' : 'muted') + '">' + (v > 0 ? '\u25B2 +' : v < 0 ? '\u25BC \u2212' : '\u00b7 ') + Math.abs(v).toFixed(2) + '</span>'; }
  // ---------------------------------------------------------------- game stories: short comments on what was notable
  var orderCache = { rev: -1, list: [] };
  function gamesInOrder() { if (orderCache.rev !== db.rev) orderCache = { rev: db.rev, list: db.games.slice().sort(function (a, b) { return gkey(a) < gkey(b) ? -1 : 1; }) }; return orderCache.list; }
  function hashPick(key, arr) { var h = 0; for (var i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0; return arr[Math.abs(h) % arr.length]; }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function seatName(s) { var p = db.players[s.p]; return p && !p.anon ? p.name : 'a guest'; }
  function deckNm(id) { var d = db.decks[id]; return d && !d.anon ? d.name : 'an unknown deck'; }
  function lvlOf(fit, id) { var r = fit.deck[id]; return r && !r.anon ? r.mean : (fit.seeds[id] != null ? fit.seeds[id] : (db.decks[id] ? db.decks[id].seed : 3.5)); }
  // Every comment has a score (how interesting) and a few wordings, picked by the game's id so they don't change on reload.
  var STORY_MIN = 5; // below this a comment isn't worth showing (favourite won, went first, a debut...)
  function gameStory(g, before, after) {
    var out = [], order = gamesInOrder(), at = order.indexOf(g), prev = at < 0 ? [] : order.slice(0, at);
    var n = g.seats.length, w = g.winner, ws = g.seats[w], W = esc(seatName(ws)), pr = E.predict(before, db, g.seats, before.seeds);
    var pct = function (x) { return Math.round(100 * x) + '%'; };
    var add = function (score, key, texts) { var t = hashPick(g.id + key, texts); out.push({ s: score, k: key.replace(/[0-9].*$/, ''), t: t.charAt(0).toUpperCase() + t.slice(1) }); };
    var fair = 1 / n, top = pr.indexOf(Math.max.apply(null, pr)), lo = Math.min.apply(null, pr), hi = Math.max.apply(null, pr);
    var wPlayer = db.players[ws.p] && !db.players[ws.p].anon ? ws.p : null;
    // chances
    if (pr[w] < fair * 0.6) add(8 + (fair * 0.6 - pr[w]) * 20, 'up', pr[w] < 0.1
      ? ['Big upset: ' + W + ' had just ' + pct(pr[w]) + ' going in.', 'Against the odds: ' + W + ' won from only ' + pct(pr[w]) + '.', 'Nobody saw this coming: ' + W + ' was given ' + pct(pr[w]) + '.']
      : ['An upset: ' + W + ' won from ' + pct(pr[w]) + '.', W + ' beat the odds, starting at ' + pct(pr[w]) + '.', 'A surprise win for ' + W + ' (' + pct(pr[w]) + ' going in).']);
    else if (w === top && pr[w] > fair * 1.5) add(3, 'fav', [W + ' was favourite at ' + pct(pr[w]) + ' and delivered.', 'As expected: the ' + pct(pr[w]) + ' favourite won.', 'No surprises: ' + W + ' went in at ' + pct(pr[w]) + '.']);
    if (top !== w && pr[top] >= 0.5) add(4 + (pr[top] - 0.5) * 10, 'fell', [esc(seatName(g.seats[top])) + ' went in as favourite (' + pct(pr[top]) + ') but couldn’t close it out.', 'The favourite, ' + esc(seatName(g.seats[top])) + ' at ' + pct(pr[top]) + ', didn’t win this one.']);
    if (hi - lo < 0.08) add(4, 'even', ['Evenly matched: every seat had between ' + pct(lo) + ' and ' + pct(hi) + '.', 'A coin flip on paper: all seats between ' + pct(lo) + ' and ' + pct(hi) + '.']);
    // luck
    var wm = ws.mull || 0;
    if (wm >= 2) add(wm >= 3 ? 8 : 7, 'mw', [W + ' won despite mulliganing to ' + (wm >= 3 ? 'five' : 'six') + '.', 'Down to ' + (wm >= 3 ? 'five' : 'six') + ' cards and still won: ' + W + '.']);
    g.seats.forEach(function (s, i) { if (i !== w && (s.mull || 0) >= 3) add(3, 'mp' + i, ['Rough start for ' + esc(seatName(s)) + ': down to five cards or fewer.', esc(seatName(s)) + ' had to mulligan to five.']); });
    if (ws.first) add(2, 'first', ['Going first worked out for ' + W + '.', W + ' went first and made it count.']);
    // players' runs
    if (wPlayer) {
      var mine = prev.filter(function (x) { return x.seats.some(function (s) { return s.p === wPlayer; }); });
      var streak = 1; for (var k = mine.length - 1; k >= 0; k--) { var xi = mine[k].seats.findIndex(function (s) { return s.p === wPlayer; }); if (mine[k].winner === xi) streak++; else break; }
      var dry = 0; for (var j = mine.length - 1; j >= 0; j--) { var yi = mine[j].seats.findIndex(function (s) { return s.p === wPlayer; }); if (mine[j].winner === yi) break; dry++; }
      var everWon = mine.some(function (x) { return x.seats[x.winner] && x.seats[x.winner].p === wPlayer; });
      if (streak >= 4) add(3 + streak, 'streak', [W + '’s ' + ordinal(streak) + ' win in a row.', W + ' is on a roll: ' + streak + ' wins in a row.']);
      else if (!everWon && mine.length >= 3) add(7, 'firstwin', [W + '’s first ever win, at the ' + ordinal(mine.length + 1) + ' attempt.', 'At last: a first win for ' + W + ' after ' + mine.length + ' games.']);
      else if (dry >= 8) add(6, 'dry', [W + '’s first win in ' + (dry + 1) + ' games.', 'A ' + dry + '-game drought ends for ' + W + '.']);
      // beating someone who had won your last few games together
      g.seats.forEach(function (s, i) {
        if (i === w || !db.players[s.p] || db.players[s.p].anon) return;
        var lost = 0;
        for (var q = prev.length - 1; q >= 0; q--) { var x = prev[q]; if (!x.seats.some(function (y) { return y.p === wPlayer; }) || !x.seats.some(function (y) { return y.p === s.p; })) continue; if (x.seats[x.winner] && x.seats[x.winner].p === s.p) lost++; else break; }
        if (lost >= 3) add(3 + lost, 'rev' + i, [W + ' finally beat ' + esc(seatName(s)) + ', who had won their last ' + lost + ' games together.', W + ' got revenge on ' + esc(seatName(s)) + ', who had won their last ' + lost + ' games together.']);
      });
    } else add(4, 'guest', ['A guest took this one.', 'The guest stole the win.', 'Win for the guest.']);
    // the end of someone else's run
    g.seats.forEach(function (s, i) {
      if (i === w || !db.players[s.p] || db.players[s.p].anon) return;
      var theirs = prev.filter(function (x) { return x.seats.some(function (y) { return y.p === s.p; }); }), run = 0;
      for (var k2 = theirs.length - 1; k2 >= 0; k2--) { var zi = theirs[k2].seats.findIndex(function (y) { return y.p === s.p; }); if (theirs[k2].winner === zi) run++; else break; }
      if (run >= 4) add(2 + run, 'end' + i, [esc(seatName(s)) + '’s winning run ends at ' + run + '.', W + ' ended ' + esc(seatName(s)) + '’s ' + run + '-game winning run.']);
    });
    // decks
    var wd = db.decks[ws.d];
    if (wd && !wd.anon) {
      var dPrev = prev.filter(function (x) { return x.seats.some(function (s) { return s.d === ws.d; }); });
      var dWins = dPrev.filter(function (x) { return x.seats[x.winner] && x.seats[x.winner].d === ws.d; }).length;
      if (!dPrev.length) add(5, 'debut', [esc(wd.name) + ' won on its debut.', 'A winning debut for ' + esc(wd.name) + '.']);
      else if (!dWins && dPrev.length >= 3) add(6, 'dfirst', ['First win for ' + esc(wd.name) + ', in its ' + ordinal(dPrev.length + 1) + ' game.', esc(wd.name) + ' finally wins, at game ' + (dPrev.length + 1) + '.']);
      if (wd.ownerId && wd.ownerId !== ws.p && wPlayer && db.players[wd.ownerId] && !db.players[wd.ownerId].anon) add(4, 'borrow', [W + ' won with ' + esc(pName(wd.ownerId)) + '’s ' + esc(wd.name) + '.', 'A win on a borrowed deck: ' + W + ' piloting ' + esc(pName(wd.ownerId)) + '’s ' + esc(wd.name) + '.']);
    }
    g.seats.forEach(function (s, i) { var d = db.decks[s.d]; if (i !== w && d && !d.anon && !prev.some(function (x) { return x.seats.some(function (y) { return y.d === s.d; }); })) add(2, 'deb' + i, ['Debut for ' + esc(d.name) + '.', 'First outing for ' + esc(d.name) + '.']); });
    var lv = g.seats.map(function (s) { return lvlOf(before, s.d); }), minLv = Math.min.apply(null, lv), maxLv = Math.max.apply(null, lv);
    var named = function (i) { var d = db.decks[g.seats[i].d]; return d && !d.anon; }; // an unknown deck's level is only a guess
    if (lv[w] === minLv && maxLv - minLv >= 0.5 && named(w)) add(6, 'weak', ['The lowest-rated deck at the table won: ' + esc(deckNm(ws.d)) + ' (' + lab(lv[w]) + ').', esc(deckNm(ws.d)) + ', the weakest deck on paper (' + lab(lv[w]) + '), took it.']);
    var strong = lv.indexOf(maxLv); if (strong !== w && maxLv - minLv >= 0.5 && db.decks[g.seats[strong].d] && !db.decks[g.seats[strong].d].anon) add(3, 'strong', ['The strongest deck on paper, ' + esc(deckNm(g.seats[strong].d)) + ' (' + lab(maxLv) + '), didn’t win.']);
    // rating moves
    var moved = null, moves = {};
    g.seats.forEach(function (s) { var a = after.deck[s.d], b = before.deck[s.d]; if (!a || !b || a.anon || moves[s.d] != null) return; moves[s.d] = toD(a.mean) - toD(b.mean); if (lab(a.mean) !== lab(b.mean)) add(4, 'lab' + s.d, [esc(deckNm(s.d)) + ' moved from ' + lab(b.mean) + ' to ' + lab(a.mean) + '.', 'New label for ' + esc(deckNm(s.d)) + ': ' + lab(a.mean) + ' (was ' + lab(b.mean) + ').']); if (!moved || Math.abs(moves[s.d]) > Math.abs(moves[moved])) moved = s.d; });
    if (moved && Math.abs(moves[moved]) >= 0.08) add(3, 'mv', ['Biggest mover: ' + esc(deckNm(moved)) + ' ' + (moves[moved] > 0 ? '+' : '−') + Math.abs(moves[moved]).toFixed(2) + '.', esc(deckNm(moved)) + ' moved most, ' + (moves[moved] > 0 ? 'up ' : 'down ') + Math.abs(moves[moved]).toFixed(2) + '.']);
    // your milestones
    var me = myId(); if (me && g.seats.some(function (s) { return s.p === me; })) { var c = prev.filter(function (x) { return x.seats.some(function (s) { return s.p === me; }); }).length + 1; if (c % 50 === 0) add(7, 'mile', ['Your ' + ordinal(c) + ' logged game.']); }
    return out.sort(function (a, b) { return b.s - a.s; });
  }

  // ---------------------------------------------------------------- one game page (new, viewing and editing)
  // A new game works on `draft` (the Log tab); a saved game on `ed`, a working copy of it that is written back
  // (with Undo) after every change. Both use the same seat picker, First & mulligans page and Felt page.
  var ed = null;
  function findGame(id) { return db.games.find(function (x) { return x.id === id; }); }
  function toDraft(g) {
    var feels = {}, est = {};
    (g.feels || []).forEach(function (f) { if (f.feel != null) { feels[f.d] = f.feel; est[f.d] = f.est; } });
    return { editId: g.id, date: g.date, winner: g.winner, note: g.note || '', feels: feels, est: est, rev: db.rev, seats: g.seats.map(function (s) {
      var pl = db.players[s.p], dk = db.decks[s.d];
      var o = { p: pl && pl.anon ? 'guest' : s.p, d: dk && dk.anon ? { anonSeed: dk.seed, keep: true } : s.d, origP: s.p, origD: s.d };
      if (s.first) o.first = true; if (s.firstRandom) o.firstRandom = true; if (s.mull) o.mull = s.mull; if (s.closeKeep) o.closeKeep = true; if (s.closeShip) o.closeShip = true; return o;
    }) };
  }
  function ctxGid() { return route.name === 'game' ? route.id : route.gid; }
  function cur() {
    var gid = ctxGid();
    if (gid) { var g = findGame(gid); if (!g) return null; if (!ed || ed.editId !== g.id || ed.rev !== db.rev) ed = toDraft(g); return ed; }
    return route.name === 'log' || route.name === 'luck' || route.name === 'felt' ? draft : null;
  }
  // turn working seats into stored seats, creating guest players / unknown decks where needed
  function buildSeats(w) {
    return w.seats.map(function (s) {
      var p = s.p, d = s.d;
      if (w.editId && p === 'guest' && s.origP && db.players[s.origP] && db.players[s.origP].anon) p = s.origP;
      else if (!p || p === 'guest') { p = uid(); db.players[p] = { id: p, name: 'Guest', anon: true, created: Date.now() }; }
      if (w.editId && d && typeof d === 'object' && d.keep && s.origD && db.decks[s.origD] && db.decks[s.origD].anon) d = s.origD;
      else if (!d) { var id0 = uid(); db.decks[id0] = { id: id0, name: 'Unknown deck', ownerId: p, anon: true, autoSeed: true, seed: 3.5, updates: [], created: Date.now() }; d = id0; }
      else if (typeof d === 'object') { var id = uid(); db.decks[id] = { id: id, name: 'Unknown deck', ownerId: p, anon: true, seed: d.anonSeed, updates: [], created: Date.now() }; d = id; }
      var out = { p: p, d: d }; if (s.first) out.first = true; if (s.first && s.firstRandom) out.firstRandom = true; if (s.mull > 0) out.mull = s.mull; if (s.closeKeep) out.closeKeep = true; if (s.closeShip && s.mull > 0) out.closeShip = true; return out;
    });
  }
  // the deck's rating when a tap is first made is what the tap compares against; later changes keep it
  function buildFeels(w, seats, keepEst) {
    var res = null;
    return Object.keys(w.feels || {}).filter(function (d) { return w.feels[d] != null && seats.some(function (st) { return st.d === d; }); }).map(function (d) {
      var e = keepEst && keepEst[d];
      if (e == null) { res = res || F(); e = res.deck[d] ? res.deck[d].mean : db.decks[d].seed; }
      return { d: d, est: e, feel: w.feels[d] };
    });
  }
  function commitEdit(w, msg) {
    var g = findGame(w.editId); if (!g) return;
    var snap = JSON.stringify({ g: g, players: db.players, decks: db.decks }), was = JSON.stringify([g.date, g.seats, g.winner, g.feels || [], g.note || '']);
    var seats = buildSeats(w);
    var feels = buildFeels(w, seats, w.est);
    g.date = w.date || g.date; g.seats = seats; g.winner = w.winner; g.feels = feels;
    var nt = (w.note || '').trim(); if (nt) g.note = nt; else delete g.note;
    pruneGuestsIn(db); ed = null;
    if (JSON.stringify([g.date, g.seats, g.winner, g.feels, g.note || '']) === was) return; // nothing really changed: keep the earlier Undo
    save();
    ui.edUndo = { id: g.id, snap: snap, msg: msg || 'Game updated' };
  }
  // after any change: a saved game is written straight away (with Undo); a new one is kept as a draft
  function changed(w, msg) { if (!w) return; if (w.editId) commitEdit(w, msg); else { w.touched = true; persistDraft(); } }
  function undoRow() {
    var u = ui.edUndo; if (!u || u.id !== ctxGid()) return '';
    return '<div class="undo-row"><span class="grow">' + esc(u.msg) + '. Ratings updated.</span><button class="btn sec small" data-act="edUndo">Undo</button></div>';
  }
  function feelWord(v) { return v > 0 ? 'stronger' : v < 0 ? 'weaker' : 'as expected'; }
  function seatTags(s, w) {
    var t = (s.first ? '<span class="pill">first</span>' : '') + ((s.mull || 0) > 0 ? '<span class="pill">' + (s.mull >= 3 ? '3+' : s.mull) + ' mull</span>' : '') +
      (s.closeKeep ? '<span class="pill">close keep</span>' : '') + (s.closeShip ? '<span class="pill">close ship</span>' : '');
    var dId = typeof s.d === 'string' ? s.d : null;
    if (dId && w.feels && w.feels[dId] != null) t += '<span class="pill">felt ' + feelWord(w.feels[dId]) + '</span>';
    return t;
  }
  function seatCard(i, art, name, deck, tags, pct, won, extra) {
    return '<div class="card seatcard' + (won ? ' winner-card on' : '') + '"><button class="seat-main" data-act="seatOpen" data-i="' + i + '"><div class="row">' + art +
      '<div class="grow"><div class="name">' + name + '</div><div class="sub">' + deck + '</div>' + (tags ? '<div class="tags">' + tags + '</div>' : '') + (extra || '') + '</div></div></button>' +
      '<button class="trophy' + (won ? ' on' : '') + '" data-act="win" data-i="' + i + '" aria-label="' + (won ? 'Winner' : 'Set as winner') + '"><b class="pct">' + (pct == null ? '' : Math.round(pct * 100) + '%') + '</b><span class="cup">🏆</span></button></div>';
  }
  function luckSummary(w) {
    var f = w.seats.findIndex(function (s) { return s.first; });
    var ms = w.seats.map(function (s, i) { return s.mull ? esc(seatTitle(s, i)) + ' ' + (s.mull >= 3 ? '3+' : s.mull) : null; }).filter(Boolean);
    return (f >= 0 ? esc(seatTitle(w.seats[f], f)) + ' first' : 'First not set') + ' · ' + (ms.length ? 'mulligans: ' + ms.join(', ') : 'no mulligans');
  }
  function feelItems(w) {
    var res = F(), th = S().feelThreshold, seen = {};
    return w.seats.map(function (s) { return s.d; }).filter(function (d) {
      if (typeof d !== 'string' || seen[d]) return false; seen[d] = 1;
      var dk = db.decks[d], r = res.deck[d];
      return dk && !dk.anon && ((w.feels && w.feels[d] != null) || !r || r.sd > th);
    });
  }
  function feltSummary(w) {
    var set = Object.keys(w.feels || {}).filter(function (d) { return w.feels[d] != null && db.decks[d]; });
    if (set.length) return set.map(function (d) { return esc(db.decks[d].name) + ' ' + feelWord(w.feels[d]); }).join(' · ');
    var n = feelItems(w).length;
    return n ? 'Optional · ' + n + (n === 1 ? ' deck' : ' decks') + ' still uncertain' : 'No decks need it';
  }
  function subRows(w, gid) {
    var a = gid ? ' data-gid="' + gid + '"' : '';
    return (!gid && !w.seats.some(function (s) { return s.first; }) ? '<button class="btn sec small dice" data-act="randFirst">\ud83c\udfb2 Pick who goes first</button>' : '') +
      '<button class="card navrow" data-act="sub" data-name="luck"' + a + '><div class="grow"><div class="name">First &amp; mulligans</div><div class="sub">' + luckSummary(w) + (w.seats.some(function (s) { return s.first && s.firstRandom; }) ? ' \u00b7 \ud83c\udfb2 picked at random' : '') + '</div></div><span class="chev">›</span></button>' +
      (S().askFeel ? '<button class="card navrow" data-act="sub" data-name="felt"' + a + '><div class="grow"><div class="name">How the decks felt</div><div class="sub">' + feltSummary(w) + '</div></div><span class="chev">›</span></button>' : '');
  }
  V.game = function () {
    var g = findGame(route.id); if (!g) return notFound();
    var w = cur(), cf = chronoFits(g), after = cf.after, before = cf.before;
    var pr = E.predict(before, db, g.seats, before.seeds);
    var cards = g.seats.map(function (s, i) {
      var won = i === g.winner, dk = db.decks[s.d], pl = db.players[s.p];
      var db0 = before.deck[s.d], da = after.deck[s.d], pb = before.player[s.p], pa = after.player[s.p];
      var deckLine = dk && !dk.anon && db0 && da ? lab(da.mean) + ' · ' + num(db0.mean) + ' → ' + num(da.mean) + ' ' + fmtDelta(toD(da.mean), toD(db0.mean)) : (dk ? 'not rated (' + (dk.autoSeed || dk.needsSeed ? 'assumed table level ' : 'estimate ') + lab(after.seeds[s.d]) + ')' : '');
      var skillLine = pl && !pl.anon && pb && pa ? 'skill ' + sgn(pb.skill) + ' → ' + sgn(pa.skill) + ' ' + fmtDelta(pa.skill, pb.skill) : '';
      var extra = '<div class="small" style="margin-top:6px">' + deckLine + '</div>' + (skillLine ? '<div class="small muted">' + skillLine + '</div>' : '');
      return seatCard(i, deckArt(dk), esc(seatTitle(w.seats[i] || { p: s.p }, i)), esc(dk ? (dk.anon ? 'Unknown deck' : dk.name) : '?'), seatTags(w.seats[i] || s, w), pr[i], won, extra);
    }).join('');
    var story = gameStory(g, before, after).filter(function (c) { return c.s >= STORY_MIN; }).slice(0, 1);
    return { title: 'Game', back: true, body: undoRow() +
      '<div class="row date-row"><span class="muted small grow">' + g.seats.length + ' players · <a class="lnk" data-act="open" data-name="day" data-date="' + esc(g.date) + '">see that day</a></span><input type="date" data-game-date="' + g.id + '" value="' + esc(g.date) + '"></div>' +
      (story.length ? '<div class="card story">' + story.map(function (c) { return '<div class="story-item">' + c.t + '</div>'; }).join('') + '</div>' : '') +
      '<p class="small muted">Tap a seat to change its player or deck, or 🏆 to change the winner; changes save straight away. Ratings show going into this game → after it, as rated at the time. Percentages are the pre-game chances.</p>' +
      cards + (g.seats.length < 6 ? '<button class="btn sec" data-act="addSeat">Add a seat</button>' : '') + subRows(w, g.id) +
      '<label>Notes</label><textarea data-game-note="' + g.id + '" rows="2" placeholder="Anything worth remembering about this game">' + esc(g.note || '') + '</textarea>' +
      '<button class="btn danger" data-act="delGame" data-id="' + g.id + '" data-back="1">Delete game</button>' };
  };

  // ---------------------------------------------------------------- logging a game
  function startLog() {
    var me = myId(), d0 = null;
    if (me) {
      var lg = db.games.filter(function (g) { return g.seats.some(function (s) { return s.p === me; }); }).sort(function (a, b) { return gkey(a) < gkey(b) ? 1 : -1; })[0];
      if (lg) { var s = lg.seats.find(function (x) { return x.p === me; }); if (db.decks[s.d] && !db.decks[s.d].anon && !db.decks[s.d].retired) d0 = s.d; }
    }
    // start from your last game's players (same seats); your deck is the one you last used, others' decks are left to pick
    var seats = lg ? lg.seats.map(function (x) { var pl = db.players[x.p]; return x.p === me ? { p: me, d: d0 } : { p: pl && !pl.anon && !pl.retired ? x.p : null, d: null }; })
      : [0, 1, 2, 3].map(function (i) { return { p: i === 0 && me ? me : null, d: i === 0 ? d0 : null }; });
    draft = { date: today(), started: today(), step: 1, winner: null, seats: seats };
    stack = []; sheet = null; form = {}; route = { name: 'log' }; render(true);
  }
  function seatReady(s) { return true; } // a seat with no player is a guest, with or without a deck
  function myTableSeed() { var me = myId(); if (!me || !draft) return null; var mine = draft.seats.find(function (s) { return s.p === me && s.d && typeof s.d === 'string' && db.decks[s.d] && !db.decks[s.d].needsSeed; }); return mine ? db.decks[mine.d].seed : null; }
  function seatLabelP(s) { return s.p ? pName(s.p) : null; }
  function seatShowP(s) { return seatLabelP(s) || 'Guest'; }
  function seatShowD(s) { return seatLabelD(s) || 'Unknown deck (table level)'; }
  function seatLabelD(s) { return s.d ? (typeof s.d === 'object' ? (s.d.keep ? 'Unknown deck' : 'Unknown (' + lab(s.d.anonSeed) + ')') : dName(s.d)) : null; }
  function draftPredict() {
    var res = F(), k = res.S.kappa, recMull = E.mullRecorded(draft.seats);
    var st = draft.seats.map(function (s) {
      var sk = s.p && res.player[s.p] && !res.player[s.p].anon ? res.player[s.p].skill : 0;
      var tl = myTableSeed();
      var dk = !s.d ? (tl != null ? tl : 3.5) : typeof s.d === 'object' ? s.d.anonSeed : (res.deck[s.d] && !res.deck[s.d].anon ? res.deck[s.d].mean : (res.seeds[s.d] != null ? res.seeds[s.d] : db.decks[s.d].seed));
      return (sk + dk - 3) * k + E.luck(res, s, recMull);
    });
    var tt = E.podT(res.podT, draft.seats.length); st = st.map(function (x) { return x * tt; });
    var mx = Math.max.apply(null, st), Z = 0, ex = st.map(function (x) { var e = Math.exp(x - mx); Z += e; return e; });
    return ex.map(function (e) { return e / Z; });
  }

  V.log = function () {
    if (!draft) startLog();
    // a new game's date follows today unless you picked one, so a draft left open for days doesn't keep its old date
    if (!draft.dateSet) draft.date = today();
    var pr = draftPredict();
    var cards = draft.seats.map(function (s, i) {
      var dk = seatLabelD(s);
      return seatCard(i, typeof s.d === 'string' ? deckArt(db.decks[s.d]) : '', esc(seatTitle(s, i)), dk ? esc(dk) : '<span class="muted">' + (s.p && s.p !== 'guest' ? 'Choose a deck' : 'Unknown deck (table level)') + '</span>', seatTags(s, draft), pr[i], draft.winner === i);
    }).join('');
    var resumed = draft.started && draft.started !== today() ? '<div class="note">Continuing a game you started on ' + esc(draft.started) + '. Tap Start over below to begin a new one.</div>' : '';
    return { title: 'Log a game', body: resumed +
      '<div class="row date-row"><span class="muted small grow">Tap a seat to pick its player and deck, and 🏆 for the winner.</span><input type="date" data-dr="date" value="' + esc(draft.date) + '"></div>' +
      cards + (draft.seats.length < 6 ? '<button class="btn sec" data-act="addSeat">Add a seat</button>' : '') + subRows(draft, null) +
      '<label>Notes</label><textarea data-dr="note" rows="2" placeholder="Optional: anything worth remembering">' + esc(draft.note || '') + '</textarea>' +
      (myId() && draft.seats.some(function (s) { return s.p === myId(); }) && draft.seats.some(function (s) { return s.p !== myId() && (s.p || s.d); }) ? '<button class="btn sec" data-act="open" data-name="bring">Which of my decks fits this table?</button>' : '') +
      '<button class="btn" data-act="saveGame"' + (draft.winner == null || draft.seats.length < 2 ? ' disabled' : '') + '>' + (draft.winner == null ? 'Tap 🏆 on the winner to save' : 'Save game') + '</button>' +
      '<button class="btn sec" data-act="startOver">Start over</button>' };
  };

  function seatTitle(s, i) { var n = seatShowP(s); return n === 'Guest' ? 'Guest (seat ' + (i + 1) + ')' : n; }
  // ---------------------------------------------------------------- which deck should I bring?
  function oppLevel(s, res) {
    if (s.d && typeof s.d === 'object') return { lvl: s.d.anonSeed, src: 'your guess ' + lab(s.d.anonSeed) };
    if (s.d) { var r = res.deck[s.d], dd = db.decks[s.d]; var lv = r && !r.anon ? r.mean : (res.seeds[s.d] != null ? res.seeds[s.d] : dd.seed); return { lvl: lv, src: dName(s.d) + ' ' + lab(lv) }; }
    var pl = s.p && s.p !== 'guest' ? db.players[s.p] : null;
    if (pl && typeof pl.deckLevel === 'number') return { lvl: pl.deckLevel, src: 'their usual level, ' + lab(pl.deckLevel) };
    if (pl) {
      var ds = Object.keys(db.decks).filter(function (k) { var d = db.decks[k]; return d.ownerId === s.p && !d.anon && !d.retired && res.deck[k] && res.deck[k].games > 0; });
      if (ds.length) { var a = ds.reduce(function (t, k) { return t + res.deck[k].mean; }, 0) / ds.length; return { lvl: a, src: 'average of their decks, ' + lab(a) }; }
    }
    return { lvl: 3.5, src: 'unknown, assumed ' + lab(3.5) };
  }
  V.bring = function () {
    if (!draft) return { title: 'Which deck?', back: true, body: '<div class="empty">Start logging a game first.</div>' };
    var me = myId(), mi = draft.seats.findIndex(function (s) { return s.p === me; });
    if (mi < 0) return { title: 'Which deck?', back: true, body: '<div class="empty">Put yourself in a seat first.</div>' };
    var res = F(), k = res.S.kappa, n = draft.seats.length, mode = db.settings.bringMode === 'deck' ? 'deck' : 'win', tt = E.podT(res.podT, n), fair = 1 / n;
    var opps = draft.seats.map(function (s, i) { if (i === mi) return null; var o = oppLevel(s, res); o.skill = s.p && s.p !== 'guest' && res.player[s.p] && !res.player[s.p].anon ? res.player[s.p].skill : 0; o.name = seatTitle(s, i); return o; });
    var others = opps.filter(Boolean), table = others.reduce(function (t, o) { return t + o.lvl; }, 0) / others.length;
    var mySkill = res.player[me] && !res.player[me].anon ? res.player[me].skill : 0;
    var mine = Object.keys(db.decks).filter(function (id) { var d = db.decks[id]; return d.ownerId === me && !d.anon && !d.retired; });
    var rows = mine.map(function (id) {
      var r = res.deck[id], lvl = r && !r.anon ? r.mean : (res.seeds[id] != null ? res.seeds[id] : db.decks[id].seed);
      function chance(withSkill) {
        var st = draft.seats.map(function (s, i) { var o = opps[i]; return i === mi ? ((withSkill ? mySkill : 0) + lvl - 3) * k * tt : ((withSkill ? o.skill : 0) + o.lvl - 3) * k * tt; });
        var mx = Math.max.apply(null, st), ex = st.map(function (x) { return Math.exp(x - mx); }), Z = ex.reduce(function (a, b) { return a + b; }, 0); return ex[mi] / Z;
      }
      return { id: id, lvl: lvl, gap: lvl - table, pWin: chance(true), pDeck: chance(false) };
    });
    if (!rows.length) return { title: 'Which deck?', back: true, body: '<div class="empty">You have no active decks. Add one, or bring one back from retirement on its Edit screen.</div>' };
    rows.sort(function (a, b) { return mode === 'win' ? Math.abs(a.pWin - fair) - Math.abs(b.pWin - fair) : Math.abs(a.gap) - Math.abs(b.gap); });
    function fit(r) {
      var x = mode === 'win' ? r.pWin - fair : r.gap, a = mode === 'win' ? 0.05 : 1 / 6, b = mode === 'win' ? 0.15 : 0.5;
      return Math.abs(x) <= a ? 'fair' : (Math.abs(x) <= b ? 'a bit ' : 'too ') + (x > 0 ? 'strong' : 'weak');
    }
    var cards = rows.map(function (r, j) {
      var fl = fit(r);
      var big = mode === 'win' ? Math.round(100 * r.pWin) + '%' : (r.gap >= 0 ? '+' : '\u2212') + Math.abs(r.gap).toFixed(2);
      var small = mode === 'win' ? 'deck ' + (r.gap >= 0 ? '+' : '\u2212') + Math.abs(r.gap).toFixed(2) + ' vs table' : 'decks only: ' + Math.round(100 * r.pDeck) + '% to win';
      return '<button class="card" data-act="bringPick" data-id="' + r.id + '"><div class="row">' + deckArt(db.decks[r.id]) + '<div class="grow"><div class="name">' + esc(db.decks[r.id].name) + (j === 0 ? '<span class="pill accent">fairest</span>' : '') + '</div><div class="sub">' + lab(r.lvl) + ' ' + num(r.lvl) + ' \u00b7 <b style="color:' + (fl === 'fair' ? 'var(--good)' : fl.indexOf('too') === 0 ? 'var(--bad)' : 'var(--warn)') + '">' + fl + '</b></div></div><div class="rate"><b>' + big + '</b><span>' + small + '</span></div></div></button>';
    }).join('');
    return { title: 'Which deck?', back: true, body:
      '<div class="seg"><button class="' + (mode === 'win' ? 'on' : '') + '" data-act="bringMode" data-v="win">Win chance</button><button class="' + (mode === 'deck' ? 'on' : '') + '" data-act="bringMode" data-v="deck">Deck power only</button></div>' +
      '<p class="small muted">' + (mode === 'win' ? 'Your chance of winning with each deck, counting decks and players. The fairest is closest to an even share (' + Math.round(100 * fair) + '% at ' + n + ' players).' : 'How far each deck\u2019s rating is from the table\u2019s average deck (' + lab(table) + ', ' + num(table) + '), in brackets, ignoring who is playing. The fairest is closest to 0.') + ' ' + (mode === 'win' ? 'Fair is within 5 points of an even share; too strong or weak is more than 15 points off.' : 'Fair is within half a step (low, mid, high) of the table; too strong or weak is more than half a bracket off.') + ' Tap a deck to use it.</p>' +
      cards +
      '<h2>The table</h2><div class="card small">' + others.map(function (o) { return '<div style="padding:3px 0"><b>' + esc(o.name) + '</b> <span class="muted">\u00b7 ' + esc(o.src) + (mode === 'win' && o.skill ? ' \u00b7 skill ' + sgn(o.skill) : '') + '</span></div>'; }).join('') +
      '<div class="muted" style="margin-top:6px">Pick opponents\u2019 decks on the previous screen if you know them; otherwise their usual level or the average of their decks is used.</div></div>' };
  };
  V.luck = function () {
    var w = cur(); if (!w) return notFound();
    var anyFirst = w.seats.some(function (s) { return s.first; });
    var first = '<div class="chips">' + w.seats.map(function (s, i) { return '<button class="chip' + (s.first ? ' on' : '') + '" data-act="setFirst" data-i="' + i + '">' + esc(seatTitle(s, i)) + '</button>'; }).join('') +
      '<button class="chip' + (anyFirst ? '' : ' on') + '" data-act="setFirst" data-i="-1">Not sure</button></div>' +
      (w === draft ? '<button class="btn sec small dice" data-act="randFirst">\ud83c\udfb2 ' + (anyFirst ? 'Pick again at random' : 'Pick at random') + '</button>' : '');
    var mull = '<div class="card">' + w.seats.map(function (s, i) {
      var m = Math.min(s.mull || 0, 3);
      var close = s.p && s.p === myId() ? '<div class="chips close-row"><span class="small muted">Close call:</span>' +
        '<button class="chip' + (s.closeKeep ? ' on' : '') + '" data-act="setClose" data-i="' + i + '" data-v="closeKeep">Keep</button>' +
        (m > 0 ? '<button class="chip' + (s.closeShip ? ' on' : '') + '" data-act="setClose" data-i="' + i + '" data-v="closeShip">Ship</button>' : '') + '</div>' : '';
      return '<div class="mullrow"><span class="grow">' + esc(seatTitle(s, i)) + '</span><div class="seg mini">' + [0, 1, 2, 3].map(function (v) { return '<button class="' + (m === v ? 'on' : '') + '" data-act="setMull" data-i="' + i + '" data-v="' + v + '">' + (v === 3 ? '3+' : v) + '</button>'; }).join('') + '</div></div>' + close;
    }).join('') + '</div>';
    return { title: 'First & mulligans', back: true, body: undoRow() +
      '<h2>Who went first?</h2>' + first +
      '<h2>Mulligans</h2>' + mull +
      '<p class="small muted">Close call: tick when a keep or ship that cost a card (after your free mulligan) was a near thing. Stats compares how they went.</p>' +
      '<p class="small muted">' + ({ decks: 'Two or more mulligans count as bad luck for the deck, beyond what its pilots usually manage. Players keep their own mulligan habits in their skill.', both: 'Two or more mulligans count as bad luck, so that seat’s deck and player take less of the blame for a loss.', off: 'Mulligans are recorded but not used for ratings (More → Luck and table size).' })[E.settingsOf(db).mullMode] + '</p>' +
      '<button class="btn" data-act="back">Done</button>' };
  };
  V.felt = function () {
    var w = cur(); if (!w) return notFound();
    var res = F(), items = feelItems(w);
    var rows = items.map(function (id) {
      var r = res.deck[id], sel = w.feels ? w.feels[id] : null, pilot = w.seats.find(function (s) { return s.d === id; });
      return '<div class="card"><div class="row">' + deckArt(db.decks[id]) + '<div class="grow"><div class="name">' + esc(db.decks[id].name) + '</div><div class="sub">' + esc(pilot ? seatShowP(pilot) : pName(db.decks[id].ownerId)) + '</div></div>' +
        (r ? '<div class="rate"><b>' + lab(r.mean) + '</b><span>±' + sdD(r.mean, r.sd, 1) + '</span></div>' : '') + '</div>' +
        '<div class="feelrow">' + [[-1, 'Weaker'], [0, 'As expected'], [1, 'Stronger']].map(function (o) { return '<button class="' + (sel === o[0] ? 'on' : '') + '" data-act="feelSet" data-d="' + id + '" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div></div>';
    }).join('');
    return { title: 'How the decks felt', back: true, body: undoRow() +
      '<p class="muted small">Optional: how each deck played compared with its rating. Go by how it played, not who won. A tap counts as a light nudge (about one game’s worth); tap again to clear. Decks are listed while their rating is still uncertain.</p>' +
      (rows || '<div class="empty">No decks here need it: unknown decks can’t be rated, and the rest are already pinned down.</div>') +
      '<button class="btn" data-act="back">Done</button>' };
  };

  // ---------------------------------------------------------------- history: games grouped by day, with filters
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(iso) { var d = new Date(iso + 'T12:00:00Z'); if (isNaN(d)) return esc(iso); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function histCard(g, label) {
    return '<button class="card hist" data-act="open" data-name="game" data-id="' + g.id + '"><div class="row"><div class="grow muted small">' + (label || esc(g.date)) + '</div><span class="muted small">' + g.seats.length + 'p ›</span></div>' +
      g.seats.map(function (s, i) { return '<div class="' + (i === g.winner ? 'w' : '') + '">' + (i === g.winner ? '🏆 ' : '') + pLink(s.p) + ' <span class="muted">– ' + dLink(s.d) + '</span></div>'; }).join('') +
      (g.note && !/^Playgroup #\d+( \d\d:\d\d)?$/.test(g.note) ? '<div class="small muted note-line">“' + esc(g.note) + '”</div>' : '') + '</button>';
  }
  function blankHF(p, d) { return { who: 'all', p: p || '', d: d || '', n: '', r: '' }; }
  // History's filters, or those of a player's or deck's games page (which start filtered to them)
  function hfOf() { return route.name === 'games' ? route.f : (ui.hf || (ui.hf = blankHF())); }
  var nthCache = { rev: -1, m: {} };
  function nthOfDay() { if (nthCache.rev !== db.rev) { var m = {}, c = {}; gamesInOrder().forEach(function (g) { c[g.date] = (c[g.date] || 0) + 1; m[g.id] = c[g.date]; }); nthCache = { rev: db.rev, m: m }; } return nthCache.m; }
  // a few of the latest games as full cards, for a player's or deck's page
  function recentCards(test, n) { var nth = nthOfDay(); return gamesInOrder().filter(test).slice(-n).reverse().map(function (g) { return histCard(g, fmtDay(g.date) + ' \u00b7 game ' + nth[g.id]); }).join(''); }
  V.history = function () { return { title: 'History', body: historyBody(hfOf(), 'history') }; };
  V.games = function () { return { title: esc(route.title || 'Games'), back: true, body: historyBody(route.f, 'games') }; };
  function historyBody(f, skey) {
    var me = myId(), nth = nthOfDay();
    var all = gamesInOrder().slice().reverse(), byDay = {};
    all.forEach(function (g) {
      var o = byDay[g.date] = byDay[g.date] || { n: 0, w: 0, l: 0 }; o.n++;
      var mi = g.seats.findIndex(function (s) { return s.p === me; }); if (mi >= 0) { if (g.winner === mi) o.w++; else o.l++; }
    });
    var list = all.filter(function (g) {
      var mi = me ? g.seats.findIndex(function (s) { return s.p === me; }) : -1, n = g.seats.length;
      if (f.who === 'mine' && mi < 0) return false;
      if (f.p && !g.seats.some(function (s) { return s.p === f.p; })) return false;
      if (f.d && !g.seats.some(function (s) { return s.d === f.d; })) return false;
      if (f.n && (f.n === '5' ? n < 5 : n !== +f.n)) return false;
      if (f.r && (mi < 0 || (f.r === 'won') !== (g.winner === mi))) return false;
      return matches(skey, g.date + ' ' + fmtDay(g.date) + ' ' + (g.note || '') + ' ' + g.seats.map(function (s) { return pName(s.p) + ' ' + dName(s.d); }).join(' '));
    });
    var seenP = {}, seenD = {};
    all.forEach(function (g) { g.seats.forEach(function (s) { var p = db.players[s.p], d = db.decks[s.d]; if (p && !p.anon) seenP[s.p] = p.name; if (d && !d.anon) seenD[s.d] = d.name; }); });
    var opts = function (map, cur, any) { return '<option value="">' + any + '</option>' + Object.keys(map).sort(function (a, b) { return map[a].localeCompare(map[b]); }).map(function (k) { return '<option value="' + esc(k) + '"' + (cur === k ? ' selected' : '') + '>' + esc(map[k]) + '</option>'; }).join(''); };
    var sel = function (k, html) { return '<select data-hf="' + k + '"' + (f[k] ? ' class="on"' : '') + '>' + html + '</select>'; };
    var base = f.base || {}, moved = f.p !== (base.p || '') || f.d !== (base.d || '');
    var active = f.who === 'mine' || moved || f.n || f.r || (ui.search && ui.search[skey]), open = f.open || moved || f.n || f.r;
    var filters = '<div class="row" style="gap:8px">' + (me ? '<div class="seg grow" style="margin:0"><button class="' + (f.who !== 'mine' ? 'on' : '') + '" data-act="hfWho" data-v="all">All games</button><button class="' + (f.who === 'mine' ? 'on' : '') + '" data-act="hfWho" data-v="mine">Mine</button></div>' : '<span class="grow"></span>') +
      '<button class="chip' + (open ? ' on' : '') + '" data-act="hfOpen">Filters' + ((f.p ? 1 : 0) + (f.d ? 1 : 0) + (f.n ? 1 : 0) + (f.r ? 1 : 0) ? ' (' + ((f.p ? 1 : 0) + (f.d ? 1 : 0) + (f.n ? 1 : 0) + (f.r ? 1 : 0)) + ')' : '') + '</button></div>' +
      (!open ? '' : '<div class="filters">' + sel('p', opts(seenP, f.p, 'Any player')) + sel('d', opts(seenD, f.d, 'Any deck')) +
      sel('n', ['', '2', '3', '4', '5'].map(function (v) { return '<option value="' + v + '"' + (f.n === v ? ' selected' : '') + '>' + (v ? (v === '5' ? '5+' : v) + ' players' : 'Any size') + '</option>'; }).join('')) +
      (me ? sel('r', [['', 'Any result'], ['won', 'I won'], ['lost', 'I lost']].map(function (o) { return '<option value="' + o[0] + '"' + (f.r === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('')) : '') + '</div>') +
      (active ? '<div class="row small" style="margin:2px 0 8px"><span class="grow muted">' + list.length + (list.length === 1 ? ' game' : ' games') + '</span><button class="lnk" data-act="hfClear">Clear filters</button></div>' : '');
    var h = '', day = null;
    list.forEach(function (g) {
      if (g.date !== day) {
        day = g.date; var o = byDay[day];
        h += '<button class="day-head" data-act="open" data-name="day" data-date="' + esc(day) + '"><span class="grow"><b>' + fmtDay(day) + '</b><span class="muted small"> · ' + o.n + (o.n === 1 ? ' game' : ' games') + '</span></span>' +
          (o.w + o.l ? '<span class="small rec">you ' + o.w + '–' + o.l + '</span>' : '') + '<span class="chev">›</span></button>';
      }
      h += histCard(g, 'Game ' + nth[g.id]);
    });
    return searchBox(skey, 'Search players, decks, notes or dates') + filters + (h || '<div class="empty">No games match.</div>');
  }

  // a day: everyone's results, your record and rating moves, and the day's highlights
  var dayCache = { k: null };
  function dayFits(date) {
    var key = date + '|' + db.rev; if (dayCache.k === key) return dayCache.v;
    var order = gamesInOrder(), idx = []; order.forEach(function (g, i) { if (g.date === date) idx.push(i); });
    if (!idx.length) return null;
    var full = F(), mk = function (games) { return E.fit({ settings: db.settings, players: db.players, decks: db.decks, games: games }, full, { quick: true }); };
    var fits = [mk(order.slice(0, idx[0]))]; idx.forEach(function (i) { fits.push(mk(order.slice(0, i + 1))); });
    dayCache = { k: key, v: { games: idx.map(function (i) { return order[i]; }), fits: fits } };
    return dayCache.v;
  }
  V.day = function () {
    var df = dayFits(route.date); if (!df) return notFound();
    var me = myId(), gs = df.games, F0 = df.fits[0], F1 = df.fits[gs.length];
    var exp = 0, wins = 0, played = 0, story = [], decks = {}, tally = {}, dorder = [];
    gs.forEach(function (g, j) {
      var b = df.fits[j], a = df.fits[j + 1], pr = E.predict(b, db, g.seats, b.seeds), mi = me ? g.seats.findIndex(function (s) { return s.p === me; }) : -1;
      if (mi >= 0) { played++; exp += pr[mi]; if (g.winner === mi) wins++; var d = g.seats[mi].d; if (!decks[d]) { decks[d] = { g: 0, w: 0 }; dorder.push(d); } decks[d].g++; if (g.winner === mi) decks[d].w++; }
      g.seats.forEach(function (s, i) { var k = db.players[s.p] && !db.players[s.p].anon ? s.p : 'guest'; tally[k] = tally[k] || { g: 0, w: 0 }; tally[k].g++; if (i === g.winner) tally[k].w++; });
      gameStory(g, b, a).filter(function (c) { return c.s >= STORY_MIN; }).slice(0, 1).forEach(function (c) { story.push({ s: c.s, k: c.k, t: c.t, g: g, j: j }); });
    });
    story.sort(function (x, y) { return y.s - x.s; });
    var per = {}, kinds = {}, hl = story.filter(function (c) { if (kinds[c.k]) return false; per[c.g.id] = (per[c.g.id] || 0) + 1; if (per[c.g.id] > 2) return false; kinds[c.k] = 1; return true; }).slice(0, 3); // the best few, one of each kind
    var you = '';
    if (played) {
      var sb = F0.player[me], sa = F1.player[me];
      you = '<h2>You</h2><div class="card"><div class="row"><div class="grow"><div class="name">' + wins + '–' + (played - wins) + '</div><div class="sub">expected about ' + exp.toFixed(1) + ' ' + (exp.toFixed(1) === '1.0' ? 'win' : 'wins') + ' from ' + played + (played === 1 ? ' game' : ' games') + '</div></div>' +
        (sb && sa ? '<div class="rate"><b>' + sgn(sa.skill) + '</b><span>skill ' + fmtDelta(sa.skill, sb.skill) + '</span></div>' : '') + '</div>' +
        dorder.map(function (d) { var b0 = F0.deck[d], a0 = F1.deck[d], x = decks[d]; return '<div class="row small day-deck">' + deckArt(db.decks[d], 'art-thumb sm') + '<span class="grow">' + dLink(d) + ' <span class="muted">' + x.w + '–' + (x.g - x.w) + '</span></span>' + (b0 && a0 && !a0.anon ? '<span>' + num(b0.mean) + ' → ' + num(a0.mean) + ' ' + fmtDelta(toD(a0.mean), toD(b0.mean)) + '</span>' : '') + '</div>'; }).join('') + '</div>';
    }
    var wl = Object.keys(tally).sort(function (a, b) { return tally[b].w - tally[a].w || tally[b].g - tally[a].g; }).map(function (k) { return '<div class="row small" style="padding:3px 0"><span class="grow">' + (k === 'guest' ? 'Guests' : pLink(k)) + '</span><span>' + tally[k].w + ' of ' + tally[k].g + '</span></div>'; }).join('');
    return { title: fmtDay(route.date), back: true, body:
      you +
      (hl.length ? '<h2>Highlights</h2><div class="card story">' + hl.map(function (c) { return '<a class="story-item" data-act="open" data-name="game" data-id="' + c.g.id + '"><span class="muted small">Game ' + (c.j + 1) + '</span> ' + c.t + '</a>'; }).join('') + '</div>' : '') +
      '<h2>Wins</h2><div class="card">' + wl + '</div>' +
      '<h2>Games</h2>' + gs.map(function (g, j) { return histCard(g, 'Game ' + (j + 1)); }).join('') };
  };

  function importInput() { return '<input type="file" id="imp" accept="application/json,.json" style="display:none">'; }

  V.more = function () {
    var s = S(), me = myId(), res = F(), cal = res.calibration || {};
    var players = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon; });
    function num(key, label, help, step) {
      return '<label>' + label + '</label><input type="number" step="' + (step || 0.1) + '" data-s="' + key + '" value="' + s[key] + '"><p class="small muted" style="margin-top:4px">' + help + '</p>';
    }
    return { title: 'More', body:
      '<h2>You</h2><select data-me><option value="">Not set</option>' + players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === me ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' +
      '<h2>Unestimated decks</h2><div class="seg"><button class="' + (s.placeholder !== 'fixed' ? 'on' : '') + '" data-act="placeholderMode" data-v="table">Match the table</button><button class="' + (s.placeholder === 'fixed' ? 'on' : '') + '" data-act="placeholderMode" data-v="fixed">Always ' + lab(3.5) + '</button></div>' +
      '<p class="small muted">Decks you never estimated (placeholders and imported guest decks) are assumed to be as strong as your own deck\u2019s estimate in that game, since you usually pick a deck to match the table. Games without you fall back to ' + lab(3.5) + '.</p>' +
      '<div class="seg"><button class="' + (s.useDeclared ? 'on' : '') + '" data-act="useDeclared" data-v="1">Use Playgroup brackets</button><button class="' + (!s.useDeclared ? 'on' : '') + '" data-act="useDeclared" data-v="0">Ignore them</button></div>' +
      '<p class="small muted">Owners\u2019 self-declared Playgroup brackets follow the card checklist, not how strong a deck plays, and made predictions worse on your data, so they are ignored by default. They still show on deck pages.</p>' +
      '<h2>Brackets</h2><div class="seg"><button class="' + (newScale() ? 'on' : '') + '" data-act="bracketScale" data-v="new">December 2026</button><button class="' + (!newScale() ? 'on' : '') + '" data-act="bracketScale" data-v="old">Before December 2026</button></div>' +
      '<p class="small muted">The December 2026 update moved the bottom of the old Bracket 3 down to 2, the top of it up into a new Bracket 4, and old Bracket 4 and cEDH into Bracket 5. Your data was converted to the new brackets once (the original is kept on this device); the old view just converts the labels back, so switching changes no data.</p>' +
      '<h2>Commander art</h2>' +
      '<div class="seg"><button class="' + (db.settings.showArt !== false ? 'on' : '') + '" data-act="showArt" data-v="1">Show</button><button class="' + (db.settings.showArt === false ? 'on' : '') + '" data-act="showArt" data-v="0">Hide</button></div>' +
      '<p class="small muted">Commander names and art come from Scryfall. The art loads from their servers when you are online. Deck Ledger is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. \u00a9Wizards of the Coast LLC.</p>' +
      '<h2>Luck and table size</h2>' +
      '<div class="seg"><button class="' + (s.useFirst ? 'on' : '') + '" data-act="useFirst" data-v="1">Allow for going first</button><button class="' + (!s.useFirst ? 'on' : '') + '" data-act="useFirst" data-v="0">Ignore</button></div>' +
      '<label>Two or more mulligans excuse</label><div class="seg">' + [['decks', 'Decks only'], ['both', 'Decks and players'], ['off', 'Nothing']].map(function (o) { return '<button class="' + (s.mullMode === o[0] ? 'on' : '') + '" data-act="mullMode" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<div class="seg"><button class="' + (s.usePod ? 'on' : '') + '" data-act="usePod" data-v="1">Allow for table size</button><button class="' + (!s.usePod ? 'on' : '') + '" data-act="usePod" data-v="0">Ignore</button></div>' +
      '<p class="small muted">In 4- and 5-player pods the leader gets stopped more often, so gaps between seats count for less there than in 3-player pods. The app learns by how much, in the background, after every few new big-pod games.</p>' +
      '<p class="small muted">When a game records who went first or who took two or more mulligans, the app learns how much each matters and takes it into account, so a deck that lost after a bad mulligan takes less of the blame. With \u201cDecks only\u201d a deck is not blamed for a bad opening hand, but each player\u2019s skill keeps their own mulligan habits, and a mulligan only shifts the odds by how far it differs from what is usual for that player. \u201cDecks and players\u201d forgives both; \u201cNothing\u201d ignores mulligans.</p>' +
      '<h2>Strength taps</h2>' +
      '<div class="seg"><button class="' + (s.askFeel ? 'on' : '') + '" data-act="askFeel" data-v="1">Show on games</button><button class="' + (!s.askFeel ? 'on' : '') + '" data-act="askFeel" data-v="0">Hide</button></div>' +
      num('feelThreshold', 'Only list decks while uncertainty is above', 'Uncertainty in bracket steps. Higher means fewer decks listed; once a deck is pinned down it stops being listed (unless you already tapped it).') +
      statsEntry() + '<h2>Estimates</h2><button class="btn sec" data-act="open" data-name="review">Review deck estimates</button>' +
      '<h2>Backup</h2><p class="small muted">Every game is saved on this device automatically as you go. A backup is just a safety copy, worth exporting now and then.</p>' +
      '<p class="small muted">iPhone: add the app to your Home Screen first and only use that icon. Safari and the Home Screen app keep separate data.</p>' +
      '<button class="btn" data-act="export">Export backup</button>' +
      '<p class="small muted" style="margin-top:4px">Last backup: ' + (db.settings.lastBackup ? esc(db.settings.lastBackup) : 'never') + '. Your data lives only in this browser, so save backups somewhere else: iCloud Drive, Google Drive or an email to yourself.</p>' +
      '<button class="btn sec" data-act="copyBackup">Copy backup as text</button>' +
      '<button class="btn sec" data-act="pickImport">Import a backup file</button>' + importInput() +
      '<label>Or paste backup text</label><textarea data-f="paste" placeholder="Paste exported JSON here">' + esc(form.paste || '') + '</textarea>' +
      '<button class="btn sec" data-act="importPaste">Import pasted text</button>' +
      '<h2>Rating model (advanced)</h2>' +
      num('seedSd', 'Trust in your seed estimates', 'Typical error of a starting estimate, in bracket steps. Lower trusts your seeds more; higher lets results move ratings faster.') +
      num('skillSd', 'Spread of player skill', 'How different players can be, in bracket steps.') +
      num('shiftPerCard', 'Rating change per card changed', 'In bracket steps. 0.027 means 25 cards moves a deck about two thirds of a bracket (mid B3 to low B4).', 0.001) +
      num('volPerCard', 'Extra uncertainty per card changed', 'In bracket steps. After an update the rating becomes this much less certain, so new games can correct it faster.', 0.001) +
      '<label>Bracket spacing</label><div class="seg"><button class="' + (s.autoSpacing ? 'on' : '') + '" data-act="autoSpacing" data-v="1">Learn from my decks</button><button class="' + (!s.autoSpacing ? 'on' : '') + '" data-act="autoSpacing" data-v="0">Fixed</button></div>' +
      calibNote(cal) +
      num('kappa', s.autoSpacing ? 'Fallback spacing (used until there is enough data)' : 'Bracket spacing', 'How big a gap one bracket step makes to win chances. Compare the examples below with how often a stronger deck really wins at your table.', 0.1) +
      '<div class="note"><div class="small">Win chance in a four-player pod against three equal decks (at the spacing in use):</div><div id="kapnote">' + kappaNote(res.S.kappa) + '</div></div>' +
      '<button class="btn sec" data-act="resetModel">Reset model settings</button>' +
      '<h2>Danger zone</h2><button class="btn danger" data-act="eraseAll">Erase everything</button>' +
      (function () { var pv = prevSnapshot(); if (!pv) return ''; var n = pv.db && pv.db.games ? pv.db.games.length : 0; return '<button class="btn sec" data-act="restorePrev">Restore data from before the last ' + esc(pv.reason) + ' (' + n + ' games, ' + new Date(pv.at).toLocaleString() + ')</button>'; })() +
      '<p class="muted small">Deck Ledger v' + VERSION + ' · data stored on this device only.</p>' };
  };

  function calibNote(cal) {
    if (!cal || cal.off) return '';
    if (!cal.ok) {
      var have = (cal.rows || []).length;
      return '<div class="note">Not enough data yet: ' + have + ' of ' + (cal.need || 3) + ' decks have ' + (cal.minGames || 20) + '+ games' + (cal.flat ? ', and their seeds are all the same bracket, so there is no spread to calibrate on' : '') + '. Using the fallback spacing for now.</div>';
    }
    var rows = cal.rows.slice().sort(function (a, b) { return b.games - a.games; }).map(function (r) {
      return '<div class="row small" style="padding:3px 0"><span class="grow">' + dLink(r.id) + ' <span class="muted">' + r.games + ' games</span></span><span class="muted">seeded ' + lab(r.seed + 3) + '</span></div>';
    }).join('');
    return '<div class="note">Spacing in use: <b>' + cal.kappa.toFixed(2) + '</b> per bracket. Your decks alone suggest ' + cal.raw.toFixed(2) + ' from ' + cal.evidence + ' games; this is blended with the fallback (' + cal.manual + ') and moves toward your data as games accumulate. Based on ' + cal.rows.length + ' well-played decks:' + rows + '<div class="small" style="margin-top:6px">This assumes your seeds are right on average across these decks. If they are all guessed too close together or too far apart, the scale inherits that.</div></div>';
  }

  function kappaNote(k) {
    var rows = [['A deck one tier up (low to mid)', 1 / 3], ['A deck one bracket up', 1], ['Mid B4 vs three low B2', 2.33], ['Mid B5 vs three low B2', 3.33]];
    return rows.map(function (r) { var e = Math.exp(k * r[1]); return '<div class="row small" style="padding:3px 0"><span class="grow">' + r[0] + '</span><b>' + Math.round(100 * e / (e + 3)) + '%</b></div>'; }).join('');
  }

  function notFound() { return { title: 'Not found', back: true, body: '<div class="empty">That item no longer exists.</div>' }; }

  // ---------------------------------------------------------------- sheets
  function sheetSortChips() {
    var cur = ui.sheetSort || 'recent';
    return '<div class="chips">' + [['recent', 'Recent'], ['name', 'A\u2013Z'], ['games', 'Most games']].map(function (o) { return '<button class="chip' + (cur === o[0] ? ' on' : '') + '" data-act="sheetSort" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>';
  }
  function sheetHtml() {
    if (!sheet) return '';
    var cw0 = cur(), body = '', i = sheet.seat, seat = cw0 && cw0.seats[i];
    if (sheet.type === 'seat') {
      var stage = sheet.stage;
      var cw = cur();
      if (stage === 'player') {
        if (sheet.adding) {
          body = '<h3>New player</h3><input type="text" data-f="newName" data-autofocus value="' + esc(form.newName || '') + '" placeholder="Name" autocomplete="off">' + skillBlock() + deckLevelBlock() + '<button class="btn" data-act="newPlayerSave">Add and use</button>';
        } else {
          var used = {}; cw.seats.forEach(function (s, j) { if (j !== i && s.p) used[s.p] = 1; });
          var lu = lastUsed();
          var list = Object.keys(db.players).map(function (k) { return db.players[k]; }).filter(function (p) { return !p.anon && !p.retired && !used[p.id]; })
            .sort(function (a, b) { return (lu.p[b.id] || 0) - (lu.p[a.id] || 0) || a.name.localeCompare(b.name); });
          var ps = ui.sheetSort || 'recent';
          if (ps === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name); });
          if (ps === 'games') { var rp = F(); list.sort(function (a, b) { return rp.player[b.id].games - rp.player[a.id].games; }); }
          list = list.filter(function (p) { return matches('sheetP', p.name); });
          body = '<h3>Seat ' + (i + 1) + ': who is playing?</h3>' + searchBox('sheetP', 'Search players') + sheetSortChips() + list.map(function (p) { return '<button class="item' + (seat.p === p.id ? ' cur' : '') + '" data-act="usePlayer" data-id="' + p.id + '"><span>' + esc(p.name) + (p.id === myId() ? ' <span class="pill accent">you</span>' : '') + '</span></button>'; }).join('') +
            '<button class="item' + (seat.p === 'guest' ? ' cur' : '') + '" data-act="usePlayer" data-id="guest"><span>Guest <span class="muted small">(not tracked)</span></span></button>' +
            '<button class="item new" data-act="newPlayerOpen"><span>+ New player</span></button>' +
            (cw.seats.length > 2 ? '<button class="item danger-item" data-act="rmSeat" data-i="' + i + '"><span>Remove this seat</span></button>' : '');
        }
      } else {
        var realP = seat && seat.p && seat.p !== 'guest';
        var top = '<div class="row seat-who"><span class="grow"><span class="muted small">Seat ' + (i + 1) + ' · player</span><br><b>' + esc(seatShowP(seat)) + '</b>' +
          (realP && cw.editId ? ' <a class="lnk small" data-act="open" data-name="player" data-id="' + esc(seat.p) + '">view</a>' : '') + '</span><button class="btn sec small" data-act="seatStage" data-v="player">Change</button></div>';
        if (sheet.mode === 'unknown') {
          body = '<h3>Unknown deck</h3><p class="muted small">Just estimate how strong it is. It will not be rated, but it counts as an opponent.</p>' + seedChips() +
            '<p class="small muted">Estimate: <b>' + E.labelFor(seedFromForm()) + '</b></p><button class="btn" data-act="useUnknown">Use this</button>';
        } else if (sheet.mode === 'new') {
          loadCommanders();
          body = '<h3>New deck for ' + esc(pName(seat.p)) + '</h3><input type="text" data-f="newName" data-cmd="1" data-autofocus value="' + esc(form.newName || '') + '" placeholder="Commander or deck name" autocomplete="off">' + suggestBox('newName') +
            seedBlock(null) + '<button class="btn" data-act="newDeckSave">Add and use</button>';
        } else {
          var usedD = {}; cw.seats.forEach(function (s, j) { if (j !== i && s.d && typeof s.d === 'string') usedD[s.d] = 1; });
          var lu2 = lastUsed(), res = F();
          var all = Object.keys(db.decks).map(function (k) { return db.decks[k]; }).filter(function (d) { return !d.anon && (!d.retired || d.id === seat.d) && !usedD[d.id]; });
          var mine = all.filter(function (d) { return realP && (d.ownerId === seat.p || lu2.pil[seat.p + '|' + d.id]); })
            .sort(function (a, b) { return (lu2.pil[seat.p + '|' + b.id] || 0) - (lu2.pil[seat.p + '|' + a.id] || 0) || a.name.localeCompare(b.name); });
          var others = all.filter(function (d) { return mine.indexOf(d) < 0; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
          var item = function (d) { return '<button class="item' + (seat.d === d.id ? ' cur' : '') + '" data-act="useDeck" data-id="' + d.id + '"><span>' + deckArt(d, 'art-thumb sm') + esc(d.name) + (cmdrText(d) ? ' <span class="muted small">' + esc(cmdrText(d)) + '</span>' : '') + (d.ownerId && d.ownerId !== seat.p ? ' <span class="muted small">' + esc(pName(d.ownerId)) + '</span>' : '') + '</span><span class="muted small">' + (res.deck[d.id] ? lab(res.deck[d.id].mean) : '') + '</span></button>'; };
          var ds = ui.sheetSort || 'recent', q = ui.search && ui.search.sheetD;
          if (ds === 'name') { mine.sort(function (a, b) { return a.name.localeCompare(b.name); }); }
          if (ds === 'games') { mine.sort(function (a, b) { return res.deck[b.id].games - res.deck[a.id].games; }); others.sort(function (a, b) { return res.deck[b.id].games - res.deck[a.id].games; }); }
          if (ds === 'recent') { others.sort(function (a, b) { return (lu2.d[b.id] || 0) - (lu2.d[a.id] || 0); }); }
          mine = mine.filter(function (d) { return matches('sheetD', d.name + ' ' + (d.commander || '') + ' ' + (d.ownerId ? pName(d.ownerId) : '')); });
          others = others.filter(function (d) { return matches('sheetD', d.name + ' ' + (d.commander || '') + ' ' + (d.ownerId ? pName(d.ownerId) : '')); });
          if (q) sheet.showAll = true;
          var curD = typeof seat.d === 'string' && db.decks[seat.d] && !db.decks[seat.d].anon && cw.editId ? ' <a class="lnk small" data-act="open" data-name="deck" data-id="' + esc(seat.d) + '">view current deck</a>' : '';
          body = top + '<h3>Which deck?' + curD + '</h3>' + searchBox('sheetD', 'Search decks or owners') + sheetSortChips() + mine.map(item).join('') +
            '<button class="item new' + (seat.d && typeof seat.d === 'object' ? ' cur' : '') + '" data-act="deckUnknown"><span>Unknown deck (just estimate)</span></button>' +
            (realP ? '<button class="item new" data-act="deckNew"><span>+ New deck</span></button>' : '') +
            (others.length ? (sheet.showAll || !mine.length ? '<h2>' + (mine.length ? 'Other decks' : 'Existing decks') + '</h2>' + others.map(item).join('') : '<button class="item" data-act="showAllDecks"><span class="muted">Show other decks (borrowed)…</span></button>') : '') +
            (cw.seats.length > 2 ? '<button class="item danger-item" data-act="rmSeat" data-i="' + i + '"><span>Remove this seat</span></button>' : '');
        }
      }
    }
    return '<div class="sheet-bg" data-act="closeSheet"><div class="sheet">' + body + '</div></div>';
  }

  // ---------------------------------------------------------------- render
  function render(toTop) {
    var main = document.querySelector('main'), st = main ? main.scrollTop : 0;
    var name = route.name;
    if (!Object.keys(db.players).length && name !== 'welcome') { name = 'welcome'; route = { name: 'welcome' }; }
    if (ui.edUndo && ui.edUndo.id !== ctxGid()) ui.edUndo = null;
    if (ui.mergeUndo && !(name === 'deck' && route.id === ui.mergeUndo.y)) ui.mergeUndo = null; // Undo only lasts while you stay on that game
    var v = V[name]();
    if (ui.updateReady) v.body = '<div class="undo-row update-row"><span class="grow">A new version of Deck Ledger is ready.</span><button class="btn small" data-act="reloadApp">Reload</button></div>' + v.body;
    app.innerHTML = '<header class="top">' + (v.back ? '<button class="icon" data-act="back" aria-label="Back">‹</button>' : '') + '<h1>' + v.title + '</h1>' + (v.right || '') + '</header><main>' + v.body + '</main>' + (name === 'welcome' ? '' : tabbar()) + sheetHtml();
    var m = document.querySelector('main'); if (m && !toTop) m.scrollTop = st;
    persistDraft();
    // focus a form's first box only when the form opens, not on every redraw (tapping a button would reopen the keyboard)
    var af = document.querySelector('[data-autofocus]');
    var afKey = af ? route.name + '|' + (route.id || '') + '|' + (sheet ? sheet.type + '|' + sheet.seat + '|' + sheet.stage + '|' + sheet.mode + '|' + (sheet.adding ? 1 : 0) : '') + '|' + (af.dataset.f || '') : null;
    if (af && afKey !== ui.lastAF) setTimeout(function () { af.focus(); }, 30);
    ui.lastAF = afKey;
    if (ui.focusSearch) { var sb = document.querySelector('input[data-search="' + ui.focusSearch + '"]'); ui.focusSearch = null; if (sb) { sb.focus(); try { sb.setSelectionRange(sb.value.length, sb.value.length); } catch (e) { /* ignore */ } } }
  }
  function searchBox(key, placeholder) {
    var v = ui.search && ui.search[key] || '';
    return '<div class="row" style="margin:4px 0 8px"><input type="text" data-search="' + key + '" value="' + esc(v) + '" placeholder="' + placeholder + '" autocomplete="off" style="padding:9px 12px">' + (v ? '<button class="icon" data-act="clearSearch" data-k="' + key + '" aria-label="Clear">\u2715</button>' : '') + '</div>';
  }
  function matches(key, text) { var v = (ui.search && ui.search[key] || '').trim().toLowerCase(); if (!v) return true; return String(text).toLowerCase().indexOf(v) >= 0; }

  // ---------------------------------------------------------------- actions
  var A = {};
  A.tab = function (d) { tab(d.v); };
  A.back = function () { if (!popHist(back)) back(); };
  A.open = function (d) { var p = {}; if (d.id) p.id = d.id; if (d.date) p.date = d.date; if (d.kind) p.kind = d.kind; if (d.owner) p.owner = d.owner; nav(d.name, p); };
  A.deckFilter = function (d) { ui.deckFilter = d.v; render(); };
  A.sb = function (d) { form.sb = +d.v; form.exact = null; form.half = null; form.seedTouched = true; render(); };
  A.st = function (d) { form.st = +d.v; form.exact = null; form.half = null; form.seedTouched = true; render(); };
  A.half = function (d) { form.half = form.half === d.v ? null : d.v; form.exact = null; form.seedTouched = true; render(); };
  A.seedAdv = function () { form.adv = !form.adv; render(); };
  A.seedAdvReset = function () { if (typeof form.exact === 'number') { form.sb = clamp(Math.floor(form.exact), 1, 5); form.st = E.tierOf(form.exact); } form.exact = null; form.half = null; form.sdx = null; form.seedTouched = true; render(); };
  A.setDir = function (d) { form.dir = d.v; render(); };
  A.closeSheet = function (d, el, e) { if (e.target === el) { var fn = function () { sheetGone(); render(); }; if (!popHist(fn)) fn(); } };

  A.createMe = function () {
    var name = (form.name || '').trim(); if (!name) { toast('Enter your name'); return; }
    var id = uid(); db.players[id] = { id: id, name: name, created: Date.now() }; applySkill(db.players[id]); db.settings.me = id; save();
    route = { name: 'decks' }; render(true);
  };
  A.saveNewPlayer = function () {
    var name = (form.name || '').trim(); if (!name) { toast('Enter a name'); return; }
    var id = uid(); db.players[id] = { id: id, name: name, created: Date.now() }; applySkill(db.players[id]); if (!myId()) db.settings.me = id; save();
    stack.pop(); route = { name: 'player', id: id }; form = {}; render(true);
  };
  A.saveEditPlayer = function (d) {
    var name = (form.name || '').trim(); if (!name) { toast('Enter a name'); return; }
    db.players[d.id].name = name; applySkill(db.players[d.id]); save(); back();
  };
  A.makeMe = function (d) { db.settings.me = d.id; save(); toast('Set as you'); render(); };
  A.toggleRetire = function (d) {
    var ent = d.kind === 'deck' ? db.decks[d.id] : db.players[d.id]; ent.retired = !ent.retired; save(); back();
  };
  A.deletePlayer = function (d) { if (!confirm('Delete this player?')) return; delete db.players[d.id]; if (db.settings.me === d.id) delete db.settings.me; save(); stack = []; route = { name: 'players' }; render(true); };
  A.mergeInto = function (d) {
    var x = db.decks[route.id], y = db.decks[d.id]; if (!x || !y) return;
    if (db.games.some(function (g) { return g.seats.some(function (s) { return s.d === x.id; }) && g.seats.some(function (s) { return s.d === y.id; }); })) {
      alert('“' + x.name + '” and “' + y.name + '” were both played in the same game, so they can’t be the same deck.'); return;
    }
    var n = F().deck[x.id] ? F().deck[x.id].games : 0;
    if (!confirm('Merge “' + x.name + '” into “' + y.name + '”?\n\nIts ' + n + (n === 1 ? ' game' : ' games') + ', taps and logged updates move across and “' + x.name + '” is removed. You can undo straight afterwards.')) return;
    var snap = JSON.stringify({ games: db.games, decks: db.decks });
    db.games.forEach(function (g) {
      g.seats.forEach(function (s) { if (s.d === x.id) s.d = y.id; });
      if (g.feels && g.feels.length) { var seen = {}; g.feels.forEach(function (f) { if (f.d === y.id) seen[y.id] = 1; }); g.feels = g.feels.filter(function (f) { if (f.d !== x.id) return true; if (seen[y.id]) return false; f.d = y.id; seen[y.id] = 1; return true; }); }
    });
    if ((x.updates || []).length) y.updates = (y.updates || []).concat(x.updates);
    ['commander', 'art', 'pgName'].forEach(function (k) { if (!y[k] && x[k]) y[k] = x[k]; });
    if (!y.ownerId && x.ownerId) y.ownerId = x.ownerId;
    if (y.retired && !x.retired) delete y.retired; // the deck is still in use
    if (x.notDup) { y.notDup = y.notDup || {}; Object.keys(x.notDup).forEach(function (k) { if (k !== y.id) y.notDup[k] = true; }); }
    if (y.needsSeed && !x.needsSeed) { ['seed', 'conf', 'seedDate', 'seedSeq', 'seedPre', 'seedHist'].forEach(function (k) { if (x[k] != null) y[k] = x[k]; else delete y[k]; }); delete y.needsSeed; }
    [draft, logDraft].forEach(function (w) { if (w && w.seats) w.seats.forEach(function (s) { if (s.d === x.id) s.d = y.id; }); });
    delete db.decks[x.id]; save();
    ui.mergeUndo = { snap: snap, y: y.id, msg: 'Merged “' + x.name + '” into this deck' };
    stack = stack.filter(function (r) { return r.id !== x.id; }); route = { name: 'deck', id: y.id }; render(true);
  };
  // remember that two look-alike decks are really different, so the hint stops showing (on both)
  A.notDup = function (d) { var a = db.decks[d.id], b = db.decks[d.o]; if (!a || !b) return; (a.notDup = a.notDup || {})[b.id] = true; (b.notDup = b.notDup || {})[a.id] = true; save(); render(); };
  A.reloadApp = function () { persistDraft(); location.reload(); };
  A.mergeUndo = function () {
    var u = ui.mergeUndo; if (!u) return; var s = JSON.parse(u.snap);
    db.games = s.games; db.decks = s.decks; ui.mergeUndo = null; save(); toast('Merge undone'); render();
  };
  A.deleteDeck = function (d) { if (!confirm('Delete this deck?')) return; delete db.decks[d.id]; save(); stack = []; route = { name: 'decks' }; render(true); };

  A.pickCmd = function (d) {
    var c = CMD && CMD.list.find(function (x) { return x.id === d.id; }); if (!c) return;
    form.pick = form.pick || {}; form[d.f] = c.n; form.pick[d.f] = c.id;
    if (d.f === 'name' && form.commander !== undefined && !form.commander) { form.commander = c.n; form.pick.commander = c.id; }
    if (d.f === 'commander' && !form.name) form.name = c.n;
    render();
  };
  A.saveNewDeck = function () {
    var name = (form.name || '').trim(); if (!name) { toast('Enter a deck name'); return; }
    if (!form.owner) { toast('Choose an owner'); return; }
    var dup = findDupDeck(form.owner, name, form.commander);
    if (dup && confirm(dupQuestion(dup))) { if (dup.retired) { delete dup.retired; save(); } stack.pop(); route = { name: 'deck', id: dup.id }; form = {}; toast('Using the existing deck'); render(true); return; }
    var sd = readSeed(null), id = uid(); db.decks[id] = { id: id, name: name, ownerId: form.owner, seed: 3, updates: [], created: Date.now() }; applySeed(db.decks[id], sd);
    var cm = (form.commander || '').trim(); if (cm && cm !== name) db.decks[id].commander = cm; setArt(db.decks[id], form.pick && (form.pick.commander || form.pick.name)); save();
    stack.pop(); route = { name: 'deck', id: id }; form = {}; render(true);
  };
  A.saveEditDeck = function (d) {
    var name = (form.name || '').trim(); if (!name) { toast('Enter a deck name'); return; }
    var x = db.decks[d.id], played = (F().deck[d.id] || {}).games || 0;
    if (!x.needsSeed && form.seedTouched && played > 0) {
      var nsd = readSeed(d.id);
      if ((nsd.seed !== x.seed || nsd.conf !== x.conf || nsd.sd !== (x.seedSd == null ? null : x.seedSd)) && !confirm('This deck has ' + played + ' game' + (played === 1 ? '' : 's') + ' logged. If you are changing the estimate because of how those games went, that counts them twice: they already move its rating. Change it anyway (for example, because you have seen the list)?')) return;
    }
    x.name = name; x.commander = (form.commander || '').trim() || undefined; x.ownerId = form.owner || null;
    setArt(x, form.pick && (form.pick.commander || form.pick.name));
    if (!x.needsSeed || form.seedTouched) { applySeed(x, readSeed(d.id)); delete x.needsSeed; }
    save(); back();
  };
  A.reviewFilter = function (d) { ui.reviewFilter = d.v; form = {}; render(true); };
  A.reviewSave = function (d) { var x = db.decks[d.id]; if (!x) return; ui.reviewUndo = { id: x.id, seed: x.seed, conf: x.conf, sd: x.seedSd, needsSeed: !!x.needsSeed, label: x.name }; applySeed(x, readSeed()); delete x.needsSeed; save(); form = {}; render(true); };
  A.reviewUndo = function () { var u = ui.reviewUndo; if (!u) return; var x = db.decks[u.id]; if (x) { x.seed = u.seed; x.conf = u.conf; if (u.sd != null) x.seedSd = u.sd; else delete x.seedSd; if (u.needsSeed) x.needsSeed = true; save(); } ui.reviewUndo = null; if (ui.reviewSkipped) delete ui.reviewSkipped[u.id]; form = {}; toast('Undone'); render(true); };
  A.reviewSkip = function (d) { ui.reviewSkipped = ui.reviewSkipped || {}; ui.reviewSkipped[d.id] = 1; form = {}; render(true); };
  A.reviewLeave = function (d) { var x = db.decks[d.id]; if (x) { x.reviewed = true; save(); } form = {}; render(true); };
  A.ctl = function (d) { var st = ui[d.k]; if (!st) return; st[d.f] = d.f === 'min' ? +d.v : d.f === 'retired' || d.f === 'open' ? d.v === '1' : d.v; render(); };
  A.sheetSort = function (d) { ui.sheetSort = d.v; render(); };
  A.clearSearch = function (d) { if (ui.search) delete ui.search[d.k]; render(); };
  A.setConf = function (d) { form.conf = d.v; form.sdx = null; form.seedTouched = true; render(); };
  A.setSkill = function (d) { form.skill = d.v; render(); };
  A.dlOff = function () { form.dlOn = false; render(); };
  A.dlb = function (d) { form.dlOn = true; form.dlb = +d.v; if (form.dlt == null) form.dlt = 1; render(); };
  A.dlt = function (d) { form.dlOn = true; form.dlt = +d.v; render(); };
  A.setSkillConf = function (d) { form.skillConf = d.v; render(); };
  A.toggleGoal = function () { form.goalOn = !form.goalOn; render(); };
  A.saveUpdate = function (d) {
    var cards = parseInt(form.cards, 10); if (!(cards >= 1)) { toast('Enter how many cards changed'); return; }
    cards = Math.min(cards, 99);
    var est = F().deck[d.id].mean, goal = form.goalOn ? fromD(seedFromForm()) : null;
    var dir = goal != null ? (goal > est ? 'up' : goal < est ? 'down' : 'same') : (form.dir || 'same');
    var u = { id: uid(), date: form.date || today(), seq: nextSeq(), cards: cards, dir: dir, shift: updateShift(cards, dir, goal, est, S()) };
    if (goal != null) u.goal = goal;
    db.decks[d.id].updates.push(u); save();
    toast('Update logged'); back();
  };
  A.savePromote = function (d) {
    var name = (form.name || '').trim(); if (!name) { toast('Enter a name'); return; }
    if (d.kind === 'player') { db.players[d.id].anon = false; db.players[d.id].name = name; applySkill(db.players[d.id]); }
    else {
      var x = db.decks[d.id]; x.anon = false; x.name = name; if (form.owner) x.ownerId = form.owner; setArt(x, form.pick && form.pick.name);
      if (x.autoSeed) { x.needsSeed = true; delete x.autoSeed; }
      else { x.conf = x.conf || 'rough'; x.seedDate = today(); x.seedSeq = db.seq; x.seedPre = true; }
    }
    save(); toast('Saved. Earlier games now count.'); back();
  };

  // --- logging
  // --- logging and editing games: a new game changes the draft; a saved game is written straight away, with Undo
  A.seatOpen = function (d) { var w = cur(); if (!w) return; var s = w.seats[+d.i]; if (!s) return; form = {}; openSheet({ type: 'seat', seat: +d.i, stage: s.p ? 'deck' : 'player', mode: 'list' }); };
  A.seatStage = function (d) { sheet.stage = d.v; sheet.adding = false; sheet.mode = 'list'; if (ui.search) delete ui.search.sheetP; render(); };
  function endSheet(msg) { var w = cur(), dirty = sheet && sheet.dirty; sheet = null; if (dirty) changed(w, msg || 'Seat changed'); if (!popHist(function () { render(); })) render(); }
  function sheetGone() { var w = cur(), dirty = sheet && sheet.dirty; sheet = null; if (dirty) changed(w, 'Seat changed'); }
  function setSeatPlayer(w, i, pid) {
    var s = w.seats[i], old = s.p; s.p = pid;
    if (typeof s.d === 'string' && db.decks[s.d] && old && old !== pid && db.decks[s.d].ownerId === old) s.d = null; // their deck leaves with them
  }
  function toDeckStage() { sheet.dirty = true; sheet.stage = 'deck'; sheet.mode = 'list'; sheet.adding = false; sheet.showAll = false; if (ui.search) delete ui.search.sheetD; render(); }
  A.usePlayer = function (d) { var w = cur(); if (!w) return; setSeatPlayer(w, sheet.seat, d.id); toDeckStage(); };
  A.newPlayerOpen = function () { sheet.adding = true; form.newName = ''; form.skill = 'avg'; form.skillConf = 'fair'; form.dlOn = false; form.dlb = 3; form.dlt = 1; render(); };
  A.newPlayerSave = function () {
    var name = (form.newName || '').trim(); if (!name) { toast('Enter a name'); return; }
    var id = uid(); db.players[id] = { id: id, name: name, created: Date.now() }; applySkill(db.players[id]); if (!myId()) db.settings.me = id; save();
    var w = cur(); setSeatPlayer(w, sheet.seat, id); form.newName = ''; toDeckStage();
  };
  A.useDeck = function (d) { var w = cur(); if (!w) return; w.seats[sheet.seat].d = d.id; sheet.dirty = true; endSheet('Deck changed'); };
  A.showAllDecks = function () { sheet.showAll = true; render(); };
  A.deckUnknown = function () { sheet.mode = 'unknown'; form.sb = 3; form.st = 1; form.exact = null; form.half = null; render(); };
  A.useUnknown = function () { var w = cur(); if (!w) return; w.seats[sheet.seat].d = { anonSeed: fromD(seedFromForm()) }; sheet.dirty = true; endSheet('Deck changed'); };
  A.deckNew = function () { sheet.mode = 'new'; form.sb = 3; form.st = 1; form.exact = null; form.half = null; form.sdx = null; form.adv = false; form.newName = ''; form.conf = 'fair'; render(); };
  A.newDeckSave = function () {
    var name = (form.newName || '').trim(); if (!name) { toast('Enter a deck name'); return; }
    var w = cur(), p = w.seats[sheet.seat].p, dup = findDupDeck(p, name, null);
    if (dup && confirm(dupQuestion(dup))) { if (dup.retired) { delete dup.retired; save(); } w.seats[sheet.seat].d = dup.id; form.newName = ''; sheet.dirty = true; endSheet('Deck changed'); return; }
    var sd = readSeed(null), id = uid();
    db.decks[id] = { id: id, name: name, ownerId: p, seed: 3, updates: [], created: Date.now() }; applySeed(db.decks[id], sd); setArt(db.decks[id], form.pick && form.pick.newName); save();
    w.seats[sheet.seat].d = id; if (form.pick) delete form.pick.newName; form.newName = ''; sheet.dirty = true; endSheet('Deck added');
  };
  A.rmSeat = function (d) {
    var w = cur(), i = +d.i; if (!w || w.seats.length <= 2) return;
    if (w.editId && w.winner === i) { toast('Pick a different winner before removing their seat'); return; }
    w.seats.splice(i, 1); if (w.winner != null) { if (w.winner === i) w.winner = null; else if (w.winner > i) w.winner--; }
    if (sheet) { sheet = null; changed(w, 'Seat removed'); if (!popHist(function () { render(); })) render(); } else { changed(w, 'Seat removed'); render(); }
  };
  A.addSeat = function () { var w = cur(); if (!w || w.seats.length >= 6) return; w.seats.push({ p: null, d: null }); changed(w, 'Seat added'); render(); };
  A.repeatPod = function () {
    var g = db.games.slice().sort(function (a, b) { return gkey(a) < gkey(b) ? 1 : -1; })[0]; if (!g) return;
    draft.seats = g.seats.map(function (s) {
      var pl = db.players[s.p], dk = db.decks[s.d];
      return { p: pl && !pl.anon ? s.p : 'guest', d: dk && !dk.anon ? s.d : { anonSeed: dk ? dk.seed : 3.5 } };
    });
    draft.winner = null; render();
  };
  A.startOver = function () {
    var used = draft && (draft.winner != null || draft.seats.some(function (s, i) { return (i > 0 && (s.p || s.d)) || s.first || s.mull; }));
    if (used && !confirm('Clear this game and start again?')) return;
    startLog();
  };
  A.win = function (d) {
    var w = cur(); if (!w) return; var i = +d.i;
    if (w.winner === i) { if (w.editId) return; w.winner = null; } else w.winner = i; // a saved game always has a winner
    changed(w, 'Winner changed'); render();
  };
  A.bringMode = function (d) { db.settings.bringMode = d.v; save(); render(); };
  A.bringPick = function (d) { var me = myId(), s = draft && draft.seats.find(function (x) { return x.p === me; }); if (s) s.d = d.id; back(); };
  // Random first player: a fair pick (crypto RNG) among all seats, with a short roll so the table can watch.
  function randIdx(n) { try { var a = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n; do { crypto.getRandomValues(a); } while (a[0] >= lim); return a[0] % n; } catch (e) { return Math.floor(Math.random() * n); } }
  A.randFirst = function () {
    var w = cur(); if (!w || w !== draft || ui.rolling) return;
    var idx = w.seats.map(function (s, i) { return i; }); // a seat with nobody picked yet is a guest, and still plays
    var pick = idx[randIdx(idx.length)], steps = 9, k = 0, start = randIdx(idx.length);
    var old = document.querySelector('.toast'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'toast roll'; document.body.appendChild(t); ui.rolling = true;
    var tick = function () {
      if (k < steps) { var j = idx[(start + k) % idx.length]; t.textContent = '\ud83c\udfb2 ' + seatTitle(w.seats[j], j); k++; setTimeout(tick, 60 + k * 12); return; }
      t.remove(); ui.rolling = false;
      w.seats.forEach(function (s, j) { if (j === pick) { s.first = true; s.firstRandom = true; } else { delete s.first; delete s.firstRandom; } });
      changed(w, 'First player picked'); render(); toast('\ud83c\udfb2 ' + seatTitle(w.seats[pick], pick) + ' goes first');
    };
    tick();
  };
  A.setFirst = function (d) { var w = cur(); if (!w) return; var i = +d.i; w.seats.forEach(function (s, j) { delete s.firstRandom; if (j === i) s.first = true; else delete s.first; }); changed(w, 'First player changed'); render(); };
  A.setMull = function (d) { var w = cur(), s = w && w.seats[+d.i]; if (!s) return; if (+d.v > 0) s.mull = +d.v; else { delete s.mull; delete s.closeShip; } changed(w, 'Mulligans changed'); render(); };
  // your own close calls: a keep or a ship you nearly decided the other way (Stats compares how they went)
  A.setClose = function (d) { var w = cur(), s = w && w.seats[+d.i]; if (!s || (d.v !== 'closeKeep' && d.v !== 'closeShip')) return; if (s[d.v]) delete s[d.v]; else s[d.v] = true; changed(w, 'Close call changed'); render(); };
  A.feelSet = function (d) { var w = cur(); if (!w) return; w.feels = w.feels || {}; var v = +d.v; if (w.feels[d.d] === v) delete w.feels[d.d]; else w.feels[d.d] = v; changed(w, 'Feel changed'); render(); };
  A.hfWho = function (d) { var f = hfOf(); f.who = d.v; if (d.v !== 'mine' && f.r) f.r = ''; render(true); };
  A.hfClear = function () { var f = hfOf(), b = f.base || {}; f.who = 'all'; f.p = b.p || ''; f.d = b.d || ''; f.n = ''; f.r = ''; f.open = false; if (ui.search) delete ui.search[route.name === 'games' ? 'games' : 'history']; render(true); };
  A.hfOpen = function () { var f = hfOf(); f.open = !f.open; render(); };
  // a player's or deck's games: the History list, starting filtered to them
  A.gamesFor = function (d) { var f = blankHF(d.p, d.d); f.base = { p: f.p, d: f.d }; if (ui.search) delete ui.search.games; nav('games', { f: f, title: d.title }); };
  A.sub = function (d) { nav(d.name, d.gid ? { gid: d.gid } : {}); };
  A.edUndo = function () {
    var u = ui.edUndo; if (!u) return; var s = JSON.parse(u.snap), k = db.games.findIndex(function (x) { return x.id === u.id; });
    if (k >= 0) db.games[k] = s.g; db.players = s.players; db.decks = s.decks; ui.edUndo = null; ed = null; save(); toast('Undone'); render();
  };
  A.saveGame = function () {
    if (!draft || draft.winner == null || draft.seats.length < 2) return;
    var seats = buildSeats(draft);
    var g = { id: uid(), date: (draft.dateSet && draft.date) || today(), seq: nextSeq(), seats: seats, winner: draft.winner, feels: [] };
    if (draft.note && draft.note.trim()) g.note = draft.note.trim();
    db.games.push(g); save();
    g.feels = buildFeels(draft, seats, null); if (g.feels.length) save(); // taps compare with each deck's rating once this game counts
    draft = null; ui.lastGame = g.id;
    toast('Game saved'); stack = []; route = { name: 'game', id: g.id }; render(true);
  };
  A.dismissUndo = function () { ui.lastGame = null; render(); };
  A.undoGame = function () { var id = ui.lastGame; if (!id) return; db.games = db.games.filter(function (g) { return g.id !== id; }); pruneGuestsIn(db); ui.lastGame = null; save(); toast('Last game removed'); render(); };
  A.delGame = function (d) { if (!confirm('Delete this game? Ratings will be recalculated.')) return; db.games = db.games.filter(function (g) { return g.id !== d.id; }); pruneGuestsIn(db); save(); if (d.back) { if (curTab === 'log') logDraft = null; else tabState[curTab] = null; curTab = 'history'; delete tabState.history; stack = []; route = { name: 'history' }; render(true); } else render(); };

  // --- settings / backup
  A.hideReview = function () { db.settings.hideReview = true; save(); toast('Hidden. Review estimates stays under More.'); render(); };
  A.statsScope = function (d) { ui.statsScope = d.v; render(true); };
  A.chartRange = function (d) { chartRange = d.v; try { localStorage.setItem('deckledger.chartRange', d.v); } catch (e) { /* ignore */ } render(); };
  A.showArt = function (d) { db.settings.showArt = d.v === '1'; save(); render(); };
  A.usePod = function (d) { db.settings.usePod = d.v === '1'; save(); render(); };
  A.bracketScale = function (d) { db.settings.bracketScale = d.v === 'old' ? 'old' : 'new'; save(); render(); };
  A.useFirst = function (d) { db.settings.useFirst = d.v === '1'; save(); render(); };
  A.mullMode = function (d) { db.settings.mullMode = d.v; delete db.settings.useMull; save(); render(); };
  A.useDeclared = function (d) { db.settings.useDeclared = d.v === '1'; save(); render(); };
  A.placeholderMode = function (d) { db.settings.placeholder = d.v; save(); render(); };
  A.askFeel = function (d) { db.settings.askFeel = d.v === '1'; save(); render(); };
  A.autoSpacing = function (d) { db.settings.autoSpacing = d.v === '1'; save(); render(); };
  A.resetModel = function () { ['seedSd', 'skillSd', 'kappa', 'shiftPerCard', 'volPerCard', 'autoSpacing'].forEach(function (k) { delete db.settings[k]; }); save(); render(); toast('Model settings reset'); };
  A.restorePrev = function () {
    var pv = prevSnapshot(); if (!pv) return;
    if (!confirm('Replace the current data with the snapshot taken before the last ' + pv.reason + '?')) return;
    snapshot('restore'); db = normalize(pv.db); save(); resetTabs(); stack = []; route = { name: 'decks' }; render(true); toast('Previous data restored');
  };
  A.eraseAll = function () {
    if (!confirm('Erase ALL players, decks and games on this device?')) return;
    if (!confirm('Really erase everything? This cannot be undone.')) return;
    snapshot('erase'); db = blank(); save(); resetTabs(); stack = []; route = { name: 'welcome' }; render(true);
  };
  function backupText() { return JSON.stringify(db, null, 1); }
  function markBackup() { db.settings.lastBackup = today(); db.settings.backupSeq = db.seq; delete db.settings.backupSnooze; save(); render(); }
  function backupDue() {
    var s = db.settings, since = db.games.filter(function (g) { return s.backupSeq == null || g.seq >= s.backupSeq; }).length;
    if (since < 5) return null;
    var days = s.lastBackup ? Math.round((Date.parse(today()) - Date.parse(s.lastBackup)) / 864e5) : null;
    if (days != null && days < 14) return null;
    if (s.backupSnooze && s.backupSnooze > today()) return null;
    return { since: since, days: days };
  }
  A.snoozeBackup = function () { var d = new Date(Date.now() + 7 * 864e5); db.settings.backupSnooze = d.toISOString().slice(0, 10); save(); render(); };
  A.export = function () {
    var text = backupText(), name = 'deck-ledger-' + today() + '.json';
    function fallback() {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); markBackup();
    }
    try {
      var file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'Deck Ledger backup' }).then(markBackup, function (e) { if (!e || e.name !== 'AbortError') fallback(); }); return; }
    } catch (e) { /* use fallback */ }
    fallback();
  };
  A.copyBackup = function () {
    var text = backupText();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast('Backup copied'); markBackup(); }, function () { toast('Copy failed'); });
    else toast('Copy not available here; use Export');
  };
  A.pickImport = function () { var el = document.getElementById('imp'); if (el) el.click(); };
  function importText(text) {
    var d; try { d = JSON.parse(text); } catch (e) { toast('That is not valid backup data'); return; }
    if (d && d.deckLedgerPatch) { applyPatch(d); return; }
    if (!d || typeof d.players !== 'object' || typeof d.decks !== 'object' || !Array.isArray(d.games)) { toast('That is not a Deck Ledger backup'); return; }
    var dv = Object.keys(d.decks).map(function (k) { return d.decks[k]; }), named = dv.filter(function (x) { return !x.anon; }).length, guestDecks = dv.length - named;
    var n = named + ' decks' + (guestDecks ? ' + ' + guestDecks + ' guest decks' : '') + ', ' + d.games.length + ' games';
    if (Object.keys(db.players).length && !confirm('Replace everything on this device with the backup (' + n + ')?')) return;
    snapshot('import'); db = normalize(d); save(); resetTabs(); stack = []; route = { name: 'decks' }; render(true); toast('Backup imported');
  }
  // A patch fills in who went first and mulligans on games you already have (matched by game and player).
  // It only fills gaps: a game where you have recorded who went first, or any mulligans, keeps your values.
  // Nothing else is touched.
  function applyPatch(pt) {
    var todo = [], miss = 0, kept = 0;
    Object.keys(pt.games || {}).forEach(function (gid) {
      var g = db.games.find(function (x) { return x.id === gid; }), e = pt.games[gid]; if (!g) { miss++; return; }
      var has = function (p) { return g.seats.some(function (s) { return s.p === p; }); };
      if ((e.first && !has(e.first)) || (e.mull && !Object.keys(e.mull).every(has))) { miss++; return; }
      var doFirst = !!e.first && !g.seats.some(function (s) { return s.first; });
      var doMull = !!e.mull && !g.seats.some(function (s) { return s.mull > 0; }) && Object.keys(e.mull).some(function (p) { return e.mull[p] > 0; });
      if ((e.first && !doFirst) || (e.mull && !doMull && g.seats.some(function (s) { return s.mull > 0; }))) kept++;
      if (doFirst || doMull) todo.push({ g: g, e: e, f: doFirst, m: doMull });
    });
    if (!todo.length) { toast(kept ? 'Nothing to add: those games already have it recorded' : 'None of those games are on this device'); return; }
    if (!confirm('Fill in who went first and mulligans' + (pt.source ? ' from ' + pt.source : '') + ' on ' + todo.length + ' games? Only blanks are filled: anything you have recorded yourself stays as it is, and nothing else changes.' + (miss ? ' (' + miss + ' games not on this device, or with different players, are skipped.)' : ''))) return;
    snapshot('patch');
    todo.forEach(function (t) { t.g.seats.forEach(function (s) { if (t.f && s.p === t.e.first) s.first = true; if (t.m && t.e.mull[s.p] > 0) s.mull = t.e.mull[s.p]; }); });
    save(); render(true); toast('Filled in ' + todo.length + ' games' + (kept ? '; ' + kept + ' already recorded were left alone' : ''));
  }
  A.importPaste = function () { importText(form.paste || ''); };

  // history charts: touch or drag to read a point (sideways drags only; vertical drags still scroll the page)
  var scrubbing = null;
  function scrubAt(svg, clientX) {
    var pts; try { pts = JSON.parse(svg.getAttribute('data-scrub')); } catch (e) { return; }
    var r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, x = (clientX - r.left) * vb.width / r.width, k = 0;
    pts.forEach(function (q, i) { if (Math.abs(q.x - x) < Math.abs(pts[k].x - x)) k = i; });
    var q = pts[k], top = +svg.getAttribute('data-top'), bot = +svg.getAttribute('data-bottom');
    var mark = svg.querySelector('.scrub-mark'); if (mark) mark.innerHTML = '<line x1="' + q.x + '" x2="' + q.x + '" y1="' + top + '" y2="' + bot + '" stroke="var(--text)" stroke-width="1" opacity=".45"/><circle cx="' + q.x + '" cy="' + q.y + '" r="5" fill="none" stroke="var(--text)" stroke-width="1.5"/>';
    var out = svg.parentNode.querySelector('.scrub-out');
    if (out) { out.classList.remove('muted'); out.innerHTML = '<b>' + esc(q.t) + '</b>' + (q.g ? ' \u00b7 <a class="lnk" data-act="open" data-name="game" data-id="' + esc(q.g) + '">open game</a>' : ''); }
  }
  document.addEventListener('pointerdown', function (e) { var sv = e.target.closest && e.target.closest('svg[data-scrub]'); if (!sv) return; scrubbing = sv; scrubAt(sv, e.clientX); });
  document.addEventListener('pointermove', function (e) { if (scrubbing) scrubAt(scrubbing, e.clientX); });
  ['pointerup', 'pointercancel'].forEach(function (t) { document.addEventListener(t, function () { scrubbing = null; }); });
  // actions that change the game being logged (so it is worth keeping as a draft)
  var TOUCH = { repeatPod: 1, bringPick: 1 }; // the rest mark the draft themselves (and leave it alone when editing a saved game)
  // ---------------------------------------------------------------- events
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.dataset.act, fn = A[act]; if (fn) fn(el.dataset, el, e);
    if (draft && TOUCH[act]) draft.touched = true;
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.dataset.f) form[t.dataset.f] = t.value;
    if (t.dataset.cmd) { if (form.pick) delete form.pick[t.dataset.f]; if (CMD) updateSuggest(t); else loadCommanders(function () { updateSuggest(t); }); }
    if (t.dataset.search) { ui.search = ui.search || {}; ui.search[t.dataset.search] = t.value; ui.focusSearch = t.dataset.search; render(); }
    if (t.dataset.s === 'kappa') { var kv = parseFloat(t.value), kn = document.getElementById('kapnote'); if (kn && isFinite(kv) && kv > 0) kn.innerHTML = kappaNote(kv); }
    if (t.dataset.seed) {
      var sv = parseFloat(t.value); if (!isFinite(sv)) return;
      form[t.dataset.seed] = sv; form.seedTouched = true; if (t.dataset.seed === 'exact') form.half = null;
      var sdNow = typeof form.sdx === 'number' ? form.sdx : seedSdDefault(), v0 = seedFromForm();
      var o1 = document.getElementById('exactout'), o2 = document.getElementById('sdout'), o3 = document.getElementById('seedout');
      if (o1) o1.textContent = v0.toFixed(2); if (o2) o2.textContent = '\u00b1' + sdNow.toFixed(2); if (o3) o3.textContent = seedOut(v0, sdNow);
    }
    if (t.dataset.dr && draft) { draft[t.dataset.dr] = t.value; if (t.dataset.dr === 'date') draft.dateSet = true; draft.touched = true; persistDraft(); }
    if (route.name === 'update' && t.dataset.f === 'cards') { var n = document.getElementById('upnote'); if (n && db.decks[route.id]) n.innerHTML = updateNote(db.decks[route.id]); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.seed) { if (typeof form.exact === 'number') { form.sb = clamp(Math.floor(form.exact), 1, 5); form.st = E.tierOf(form.exact); } render(); return; } // sync the chips and presets once the slider is let go
    if (t.dataset.s) {
      var v = parseFloat(t.value);
      if (isFinite(v) && v > 0) { db.settings[t.dataset.s] = v; save(); } else { delete db.settings[t.dataset.s]; save(); }
    }
    if (t.dataset.gameNote) { var nw = cur(); if (nw && nw.editId === t.dataset.gameNote) { nw.note = t.value; commitEdit(nw, 'Note saved'); render(); } }
    if (t.dataset.hf) { hfOf()[t.dataset.hf] = t.value; render(true); }
    if (t.dataset.gameDate) { var gw = cur(); if (gw && gw.editId === t.dataset.gameDate && t.value) { gw.date = t.value; commitEdit(gw, 'Date changed'); render(); } }
    if (t.hasAttribute('data-me')) { if (t.value) db.settings.me = t.value; else delete db.settings.me; save(); toast('Saved'); }
    if (t.id === 'imp' && t.files && t.files[0]) {
      var r = new FileReader(); r.onload = function () { importText(String(r.result)); }; r.readAsText(t.files[0]); t.value = '';
    }
  });

  // Keep the layout inside the visible viewport (soft keyboard, Android system bars), and hide the tab bar while typing.
  (function () {
    var vv = window.visualViewport; if (!vv) return;
    var base = window.innerHeight;
    function fit() {
      var h = Math.round(vv.height);
      document.documentElement.style.setProperty('--vvh', h + 'px');
      document.body.classList.toggle('kb', h < base * 0.75);
    }
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    window.addEventListener('orientationchange', function () { setTimeout(function () { base = window.innerHeight; fit(); }, 300); });
    fit();
  })();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    // An open app keeps running its old code until restarted, and phones keep it alive in the background.
    // So look for a new version whenever the app comes back to the front, and offer a reload when one takes over.
    var hadSW = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () { }); });
    }).catch(function () { });
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (!hadSW) { hadSW = true; return; } ui.updateReady = true; render(); });
  }
  window.__DL = { get db() { return db; }, F: F, get podBusy() { return podBusy; }, go: function (name, params) { nav(name, params); }, get draft() { return draft; } };
  setTimeout(maybeLearnPod, 2000);
  setTimeout(loadCommanders, 1500);
  render(true);
})();
