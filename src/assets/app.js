// Jipandan clip gallery: a board of audio clip chips.
//
// Every field on a clip other than `title` and `audio` is a "dimension".
// Any dimension can set the columns, the chip colour, the sort order, or a filter.
// Dimensions come from `dimensions` in data/clips.json, or are inferred from the clips.
//
// The local triage page (triage/) reuses this board. It sets `window.clipBoardHooks` before this
// script runs, and drives the board through `window.clipBoard`. The published viewer sets no hooks.
(() => {
  'use strict';

  const hooks = window.clipBoardHooks || {};
  // The published gallery (no hooks) also has stars, a selected clip and the clip bar; the triage page has its own.
  const GALLERY = !window.clipBoardHooks;
  const STARRED = 'starred';                  // the "★ Starred" filter's key, in links as f.starred=yes
  const STARS_STORE = 'jipandan-gallery:stars'; // starred clips' names, in this browser only
  const DATA_URL = 'data/clips.json';
  const RESERVED = new Set(['title', 'audio']);
  const NONE = '(none)';

  // Background and icon colour pairs. Neighbours differ in lightness, not only hue.
  const PALETTE = [
    ['#c2410c', '#ffffff'],
    ['#7dd3fc', '#0c2a3a'],
    ['#3730a3', '#ffffff'],
    ['#fde047', '#3a2f00'],
    ['#0f766e', '#ffffff'],
    ['#f9a8d4', '#4a0d2b'],
    ['#7e22ce', '#ffffff'],
    ['#86efac', '#0b3a1c'],
    ['#1d1f3a', '#ffffff'],
    ['#fdba74', '#4a2100'],
  ];
  const PLAIN = ['#e8542a', '#ffffff'];

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5v17l15-8.5z"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5z"/></svg>';

  const $ = (id) => document.getElementById(id);
  // Interface text: src/assets/i18n.mjs, loaded by the page before this script. Data values are never translated.
  const I = window.i18n;
  const t = I.t;
  const show = (v) => (v === NONE ? t('value.none') : v); // a value as displayed; "(none)" in the page's language
  const fieldText = (d, clip) => d.label + t('sep.colon') + valuesOf(clip, d.key).map(show).join(t('sep.list'));

  let dims = [];   // [{ key, label, name, order? }]: `name` from clips.json, `label` as shown (see relabel)
  let clips = [];  // [{ id, title, audio, ...dimension fields }]
  let state = { cols: '', colour: '', sort: 'title', q: '', filters: {} }; // filters: { key: { not, values } }
  const FC = window.FilterChips; // src/assets/filter-chips.mjs, loaded by the page before this script
  const P = window.picking;      // src/assets/picking.mjs: selecting several clips, and what Copy paths copies
  let filterBar = null;
  // The selected clips, by `audio` (see picking.mjs), and the last chip clicked. In the gallery one
  // selected clip shows in the clip bar; on either page several show in the selection bar.
  let picked = new Set();
  let anchor = null;
  let linkedName = '';     // a clip named in the page address (#clip=<name>), selected once the board is drawn

  // Stars live in this browser's storage only, so each teammate keeps their own. Storage can be blocked
  // (private windows, some previews): then stars still work until the page is closed.
  const stars = (() => {
    try { return new Set(JSON.parse(localStorage.getItem(STARS_STORE) || '[]')); } catch { return new Set(); }
  })();
  function saveStars() {
    try { localStorage.setItem(STARS_STORE, JSON.stringify([...stars])); } catch { /* not saved; kept for this visit */ }
  }

  const player = new Audio();
  let playingId = null;
  const broken = new Set();

  // ---------- data helpers ----------

  function humanise(key) {
    const s = key.replace(/[-_]+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // A dimension value can be a string, a number, or a list of them. Always returns a non-empty list.
  function valuesOf(clip, key) {
    const v = clip[key];
    const list = Array.isArray(v) ? v : (v === undefined || v === null ? [] : [v]);
    const clean = list.map((x) => String(x).trim()).filter(Boolean);
    return clean.length ? clean : [NONE];
  }

  // A clip's unique name: its audio file name without the extension, such as "0511_2204_(倒吸一口氣)".
  // The triage page never gives two clips the same file name, so this tells clips with the same title apart.
  function clipName(clip) {
    const file = String(clip.audio || '').split('/').pop();
    let name;
    try { name = decodeURIComponent(file); } catch { name = file; }
    return name.replace(/\.[^.]+$/, '') || clip.title;
  }

  // Values for filtering: a dimension's values, or for the "★ Starred" filter, whether the clip is starred.
  function valuesFor(clip, key) {
    if (key === STARRED) return [stars.has(clipName(clip)) ? 'yes' : 'no'];
    return valuesOf(clip, key);
  }

  function inferDims(list) {
    const keys = [];
    for (const clip of list) {
      for (const [k, v] of Object.entries(clip)) {
        if (RESERVED.has(k) || keys.includes(k)) continue;
        const ok = (x) => typeof x === 'string' || typeof x === 'number';
        if (ok(v) || (Array.isArray(v) && v.every(ok))) keys.push(k);
      }
    }
    return keys.map((key) => ({ key, name: humanise(key) }));
  }

  function dimByKey(key) {
    return dims.find((d) => d.key === key);
  }

  // Distinct values of a dimension: the declared `order` first, then the rest A–Z, "(none)" last.
  function valueList(dim, list) {
    const seen = new Set();
    for (const clip of list) for (const v of valuesOf(clip, dim.key)) seen.add(v);
    const ordered = (dim.order || []).map(String).filter((v) => seen.has(v));
    const rest = [...seen]
      .filter((v) => v !== NONE && !ordered.includes(v))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    const out = ordered.concat(rest);
    if (seen.has(NONE)) out.push(NONE);
    return out;
  }

  // ---------- state in the URL hash, so a view can be shared as a link ----------

  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const keys = dims.map((d) => d.key);
    const pick = (v, fallback, allowed) => (allowed.includes(v) ? v : fallback);
    const filters = FC.fromParams(p, GALLERY ? keys.concat(STARRED) : keys); // f.<key>=value, repeated; nf.<key> for "is not"
    if (p.get('clip')) linkedName = p.get('clip');
    // A dimension marked `defaultSort` (such as the batch, newest first) sorts the board until the viewer picks another order.
    const sortDim = dims.find((d) => d.defaultSort);
    state = {
      cols: pick(p.get('cols'), keys[0], keys),
      colour: pick(p.get('colour'), keys[1] || keys[0] || 'none', keys.concat('none')),
      sort: pick(p.get('sort'), sortDim ? 'dim:' + sortDim.key : 'title', sortOptions().map((o) => o.value)),
      q: p.get('q') || '',
      filters,
    };
  }

  function writeHash() {
    const p = new URLSearchParams();
    p.set('cols', state.cols);
    p.set('colour', state.colour);
    p.set('sort', state.sort);
    if (state.q) p.set('q', state.q);
    FC.toParams(state.filters, p);
    history.replaceState(null, '', '#' + p.toString());
  }

  // ---------- controls ----------

  function sortOptions() {
    return [
      { value: 'title', label: t('sort.title') },
      { value: 'title-desc', label: t('sort.titleDesc') },
      { value: 'file', label: t('sort.file') },
      ...dims.map((d) => ({ value: 'dim:' + d.key, label: d.label })),
    ];
  }

  function fillSelect(select, options, value) {
    select.replaceChildren(...options.map((o) => {
      const opt = document.createElement('option');
      opt.value = o.value;
      opt.textContent = o.label;
      return opt;
    }));
    select.value = value;
    fitSelect(select);
  }

  // The view line's dropdowns read as text: each is as wide as its chosen value, plus room for the chevron.
  const measure = document.createElement('canvas').getContext('2d');
  function fitViewSelects() {
    ['columns-by', 'colour-by', 'sort-by'].forEach((id) => fitSelect($(id)));
  }

  function fitSelect(select) {
    const option = select.options[select.selectedIndex];
    if (!option || !select.closest('.ghost')) return;
    measure.font = getComputedStyle(select).font;
    const pad = parseFloat(getComputedStyle(select).paddingLeft) + 24;
    select.style.width = Math.ceil(measure.measureText(option.text).width + pad) + 'px';
  }

  function buildControls() {
    const dimOptions = dims.map((d) => ({ value: d.key, label: d.label }));
    fillSelect($('columns-by'), dimOptions, state.cols);
    fillSelect($('colour-by'), dimOptions.concat({ value: 'none', label: t('view.nothing') }), state.colour);
    fillSelect($('sort-by'), sortOptions(), state.sort);
    $('search').value = state.q;

    // The "+ Filter" bar is built once and then only told about new filters, so an open menu survives redraws.
    if (filterBar) { filterBar.set(state.filters); return; }
    filterBar = FC.createFilterChips($('filters'), {
      fields: dims.map((d) => ({ key: d.key, label: d.label }))
        .concat(GALLERY ? [{ key: STARRED, label: t('filter.starred'), flag: 'yes' }] : []),
      values: (key) => valueList(dimByKey(key), clips),
      display: (key, value) => show(value),
      text: {
        add: t('filter.add'), clear: t('filter.clear'), remove: t('filter.remove'), is: t('filter.is'), isNot: t('filter.isNot'),
        empty: t('filter.empty'), done: t('filter.done'), colon: t('sep.colon'), list: t('sep.list'),
      },
      count: (key, value) => {
        const others = FC.filterRows(FC.without(state.filters, key), valuesFor);
        return clips.filter((c) => others(c) && searchMatches(c) && valuesFor(c, key).includes(value)).length;
      },
      filters: state.filters,
      onChange: (filters) => { state.filters = filters; update(); },
    });
  }

  // ---------- rendering ----------

  // Search matches the title, any dimension value (game, use case, batch…) or the clip's file name.
  // Returns null for no match, or where it matched: { title: true } or { field: 'Source game' } (in the page's language).
  function searchHit(clip) {
    const q = state.q.toLowerCase();
    if (!q) return {};
    if (clip.title.toLowerCase().includes(q)) return { title: true };
    for (const d of dims) {
      if (valuesOf(clip, d.key).some((v) => v !== NONE && v.toLowerCase().includes(q))) return { field: d.label };
    }
    if (clipName(clip).toLowerCase().includes(q)) return { field: t('search.fileName') };
    return null;
  }

  function searchMatches(clip) {
    return searchHit(clip) !== null;
  }

  function matches(clip) {
    return FC.filterRows(state.filters, valuesFor)(clip) && searchMatches(clip);
  }

  function sorter() {
    const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
    if (state.sort === 'title-desc') return (a, b) => byTitle(b, a);
    if (state.sort === 'file') return (a, b) => a.id - b.id;
    if (state.sort.startsWith('dim:')) {
      const dim = dimByKey(state.sort.slice(4));
      const rank = new Map(valueList(dim, clips).map((v, i) => [v, i]));
      return (a, b) => (rank.get(valuesOf(a, dim.key)[0]) - rank.get(valuesOf(b, dim.key)[0])) || byTitle(a, b);
    }
    return byTitle;
  }

  function colourMap() {
    const map = new Map();
    const dim = dimByKey(state.colour);
    if (!dim) return map;
    // Built from all clips, not just the filtered ones, so colours stay put while filtering.
    valueList(dim, clips).forEach((v, i) => map.set(v, PALETTE[i % PALETTE.length]));
    return map;
  }

  function chipFor(clip, colours) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.id = clip.id;
    btn.dataset.audio = clip.audio || '';
    const colourDim = dimByKey(state.colour);
    const [bg, fg] = colourDim ? colours.get(valuesOf(clip, colourDim.key)[0]) : PLAIN;
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = bg;
    dot.style.fill = fg;
    btn.style.setProperty('--fill', bg); // the playing chip fills with its own colour
    const label = document.createElement('span');
    label.className = 'label';
    label.lang = 'zh-Hant'; // titles are the team's Chinese, so Chinese fonts and line breaks even on the English page
    const hit = searchHit(clip) || {};
    const at = hit.title ? clip.title.toLowerCase().indexOf(state.q.toLowerCase()) : -1;
    if (at >= 0) {
      // Mark the searched text in the title.
      const mark = document.createElement('mark');
      mark.textContent = clip.title.slice(at, at + state.q.length);
      label.append(clip.title.slice(0, at), mark, clip.title.slice(at + state.q.length));
    } else {
      label.textContent = clip.title;
    }
    btn.append(dot, label);
    if (hit.field) {
      // Found through another field: say which, so the match makes sense.
      const why = document.createElement('span');
      why.className = 'why';
      why.textContent = '· ' + hit.field.toLowerCase();
      btn.append(why);
    }
    if (GALLERY && stars.has(clipName(clip))) {
      const star = document.createElement('span');
      star.className = 'star';
      star.setAttribute('aria-label', t('chip.starred'));
      star.textContent = '★';
      btn.append(star);
    }
    btn.title = dims.map((d) => fieldText(d, clip)).join('\n') + (GALLERY ? '\n' + clipName(clip) : '');
    // Shift-click would also select the page's text between two chips.
    btn.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
    btn.addEventListener('click', (e) => {
      const target = { key: clip.audio, col: btn.closest('.column')?.dataset.value ?? null };
      const column = [...(btn.closest('.chips')?.querySelectorAll('.chip') || [])].map((el) => el.dataset.audio);
      const next = P.nextPick({ picked, anchor }, target, { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey }, column);
      setPicked(next.picked, next.anchor);
      if (!next.play) return; // adding to or taking from a selection never plays, nor moves the triage page's clip
      toggle(clip);
      if (hooks.onChipClick) hooks.onChipClick(clip, btn);
    });
    paintChip(btn);
    if (hooks.decorateChip) hooks.decorateChip(btn, clip);
    return btn;
  }

  function paintChip(btn) {
    const id = Number(btn.dataset.id);
    const clip = clips[id];
    const playing = id === playingId;
    btn.classList.toggle('playing', playing);
    btn.classList.toggle('broken', broken.has(id));
    btn.setAttribute('aria-pressed', String(playing));
    btn.setAttribute('aria-label', t(broken.has(id) ? 'chip.missing' : 'chip.play', { title: clip.title }));
    btn.querySelector('.dot').innerHTML = playing ? ICON_STOP : ICON_PLAY;
    btn.style.setProperty('--progress', playing ? progressPercent() : '0%');
    if (GALLERY) btn.classList.toggle('selected', picked.size === 1 && picked.has(clip.audio));
    // One of several selected clips: a ring and a tick.
    const inMany = picked.size > 1 && picked.has(clip.audio);
    btn.classList.toggle('picked', inMany);
    const tick = btn.querySelector('.tick');
    if (inMany && !tick) {
      const mark = document.createElement('span');
      mark.className = 'tick';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '✓';
      btn.append(mark);
    } else if (!inMany && tick) {
      tick.remove();
    }
  }

  function repaintChips() {
    document.querySelectorAll('.chip').forEach(paintChip);
  }

  function render() {
    const visible = clips.filter(matches);
    const colours = colourMap();

    $('legend').replaceChildren(...[...colours].map(([value, [bg]]) => {
      const span = document.createElement('span');
      const swatch = document.createElement('i');
      swatch.style.background = bg;
      span.append(swatch, show(value));
      return span;
    }));
    const shown = document.createElement('b');
    shown.textContent = visible.length;
    const total = visible.length === clips.length
      ? I.parts('total.all', { n: visible.length })
      : I.parts('total.some', { n: visible.length, all: clips.length });
    $('total').replaceChildren(...total.map((x) => (x === visible.length ? shown : String(x))));

    const message = $('message');
    message.hidden = visible.length > 0;
    message.textContent = t(clips.length ? 'board.noMatch' : 'board.noClips');

    const colsDim = dimByKey(state.cols);
    const sort = sorter();
    let columns = colsDim ? valueList(colsDim, visible) : [];
    if (colsDim && hooks.orderColumns) columns = hooks.orderColumns(columns, colsDim.key);
    $('board').replaceChildren(...columns.map((value) => {
      const items = visible.filter((c) => valuesOf(c, colsDim.key).includes(value)).sort(sort);
      const section = document.createElement('section');
      section.className = 'column';
      section.dataset.value = value;
      const h2 = document.createElement('h2');
      const count = document.createElement('small');
      count.textContent = items.length;
      h2.append(show(value) + ' ', count);
      const chips = document.createElement('div');
      chips.className = 'chips';
      chips.append(...items.map((c) => chipFor(c, colours)));
      section.append(h2, chips);
      if (hooks.decorateColumn) hooks.decorateColumn(section, value, colsDim.key);
      return section;
    }));
  }

  function update() {
    writeHash();
    render();
    renderBars();
  }

  // ---------- the selection ----------

  // The selected clips that are still in the list, in list order.
  const pickedClips = () => clips.filter((c) => picked.has(c.audio));
  // The one selected clip, or null when none or several are selected.
  const single = () => { const list = pickedClips(); return list.length === 1 ? list[0] : null; };

  function setPicked(next, at = anchor) {
    picked = next;
    anchor = at;
    repaintChips();
    renderBars();
  }

  function select(id) {
    const clip = id === null ? null : clips[id];
    setPicked(clip ? new Set([clip.audio]) : new Set(), clip ? { key: clip.audio, col: null } : null);
  }

  function renderBars() {
    renderClipBar();
    renderPickBar();
  }

  // ---------- the clip bar (gallery only): the selected clip's name, Star, Copy name, Copy link, Copy path ----------

  function renderClipBar() {
    const bar = $('clipbar');
    if (!bar) return;
    const clip = single();
    bar.hidden = !clip;
    if (!clip) return;
    $('clipbar-title').textContent = clip.title;
    $('clipbar-meta').textContent = dims.map((d) => fieldText(d, clip)).join(' · ');
    $('clipbar-name').textContent = clipName(clip);
    const starred = stars.has(clipName(clip));
    const star = $('clipbar-star');
    star.textContent = t(starred ? 'clipbar.starred' : 'clipbar.star');
    star.setAttribute('aria-pressed', String(starred));
  }

  function toggleStar() {
    const name = clipName(single());
    if (stars.has(name)) stars.delete(name); else stars.add(name);
    saveStars();
    update(); // the star mark, the "★ Starred" filter and its counts all change
    filterBar.refresh();
  }

  // A link that opens the gallery with this clip selected. It carries only the clip, not the current view.
  function clipLink(clip) {
    return location.href.split('#')[0] + '#clip=' + encodeURIComponent(clipName(clip));
  }

  let toastTimer = 0;
  function toast(text) {
    if (hooks.toast) return hooks.toast(text); // the triage page shows messages its own way
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
  }

  // Copy text, or a promise of it (Safari only allows a clipboard write started by the click itself, so
  // text that needs a request first is handed over as a promise). `done` is the message key, and
  // `vars` its values. With no clipboard access (an http page, or permission refused), the text is put
  // in `fallback` and selected, so it can be copied by hand.
  async function copy(text, done, fallback, vars) {
    try {
      if (typeof text !== 'string' && window.ClipboardItem && navigator.clipboard.write) {
        const blob = Promise.resolve(text).then((s) => new Blob([s], { type: 'text/plain' }));
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      if (fallback.id === 'pickbar-text') fallback.hidden = true;
      toast(t(done, vars));
    } catch {
      fallback.textContent = await text;
      fallback.hidden = false;
      const range = document.createRange();
      range.selectNodeContents(fallback);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      toast(t('copy.byHand'));
    }
  }

  function wireClipBar() {
    if (!$('clipbar')) return;
    $('clipbar-star').addEventListener('click', toggleStar);
    $('clipbar-copy').addEventListener('click', () => copy(clipName(single()), 'copied.name', $('clipbar-name')));
    $('clipbar-link').addEventListener('click', () => copy(clipLink(single()), 'copied.link', $('clipbar-name')));
    $('clipbar-path').addEventListener('click', () => copy(pathsOf([single()]), 'copied.path', $('clipbar-name')));
    $('clipbar-close').addEventListener('click', () => select(null));
  }

  // ---------- the selection bar: several selected clips (and on the triage page, one), and Copy paths ----------

  // Whether this page can get full paths on this computer: only from the triage server (npm run triage,
  // which also serves the gallery at /gallery/). Asked once; a plain static server or GitHub Pages
  // can't, and then Copy paths copies web links.
  let localAnswer = null; // a promise of true or false, once asked
  let canLocal = false;    // its answer, once known
  function hasLocalPaths() {
    if (!localAnswer) {
      localAnswer = !P.isLocalHost(location.hostname) ? Promise.resolve(false)
        : askPaths([]).then((paths) => Array.isArray(paths), () => false);
      localAnswer.then((yes) => { canLocal = yes; renderPickBar(); });
    }
    return localAnswer;
  }

  async function askPaths(audio) {
    const res = await fetch('/api/paths', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).paths;
  }

  // The text Copy paths copies for these clips: full paths when the server can give them, else links.
  async function pathsOf(list) {
    const urls = list.map((c) => new URL(c.audio, location.href).href);
    if (!(await hasLocalPaths())) return P.pathsText(urls);
    try { return P.pathsText(urls, await askPaths(list.map((c) => c.audio))); } catch { return P.pathsText(urls); }
  }

  const NAMES_SHOWN = 6; // titles shown in the bar before "+N more"

  function renderPickBar() {
    const bar = $('pickbar');
    if (!bar) return;
    const list = pickedClips();
    // The gallery shows one selected clip in its clip bar; the triage page has no clip bar.
    bar.hidden = list.length < (GALLERY ? 2 : 1);
    if (bar.hidden) { $('pickbar-text').hidden = true; return; }
    const n = list.length;
    $('pickbar-title').textContent = n === 1 ? list[0].title : t('pickbar.count', { n });
    $('pickbar-title').lang = n === 1 ? 'zh-Hant' : '';
    hasLocalPaths();
    $('pickbar-meta').textContent = t(canLocal ? 'pickbar.local' : 'pickbar.web', { n });
    const names = $('pickbar-names');
    names.hidden = n < 2;
    names.replaceChildren(...list.slice(0, NAMES_SHOWN).map((c) => {
      const span = document.createElement('span');
      span.lang = 'zh-Hant';
      span.textContent = c.title;
      return span;
    }));
    if (n > NAMES_SHOWN) {
      const more = document.createElement('span');
      more.className = 'more';
      more.textContent = t('pickbar.more', { n: n - NAMES_SHOWN });
      names.append(more);
    }
    $('pickbar-copy').textContent = t('pickbar.copy', { n });
  }

  function wirePickBar() {
    if (!$('pickbar')) return;
    $('pickbar-copy').addEventListener('click', () => {
      const list = pickedClips();
      copy(pathsOf(list), 'copied.paths', $('pickbar-text'), { n: list.length });
    });
    $('pickbar-close').addEventListener('click', () => select(null));
    // Esc clears the selection (the triage page also clears its selected clip on Esc).
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !picked.size || e.isComposing) return;
      if (e.target.closest && e.target.closest('input, select, textarea, dialog, [contenteditable]')) return;
      if (document.querySelector('dialog[open]')) return;
      select(null);
    });
  }

  // A clip named in the address (#clip=<name>): select it and bring it into view. Browsers don't let a
  // page play sound before a click, so it waits for one.
  function openLinkedClip() {
    if (!GALLERY || !linkedName) return;
    const clip = clips.find((c) => clipName(c) === linkedName);
    linkedName = '';
    if (!clip) return toast(t('link.gone'));
    select(clip.id);
    const chip = document.querySelector(`.chip[data-id="${clip.id}"]`);
    if (chip) chip.scrollIntoView({ block: 'center', inline: 'center' });
  }

  // ---------- playback ----------

  function toggle(clip) {
    if (playingId === clip.id) {
      player.pause();
      playingId = null;
      repaintChips();
      return;
    }
    playingId = clip.id;
    // Load the new clip before repainting, so its fill starts at 0% rather than where the last one was.
    if (clip.audio) player.src = new URL(clip.audio, location.href).href;
    repaintChips();
    if (!clip.audio) return markBroken(clip.id);
    player.play().catch((err) => {
      if (err && err.name === 'AbortError') return; // another chip was clicked first
      markBroken(clip.id);
    });
  }

  // How far the playing clip has got, as a CSS percentage. 0% until the length is known.
  function progressPercent() {
    const { currentTime, duration } = player;
    if (!Number.isFinite(duration) || duration <= 0) return '0%';
    return `${Math.min(100, (currentTime / duration) * 100).toFixed(2)}%`;
  }

  // While a clip plays, move the fill on its chip (every copy, when it sits in several columns) each
  // frame; timeupdate alone fires only about four times a second, which looks jumpy on short clips.
  let frame = 0;
  function tick() {
    frame = 0;
    if (playingId === null || player.paused) return;
    const value = progressPercent();
    document.querySelectorAll(`.chip[data-id="${playingId}"]`).forEach((el) => el.style.setProperty('--progress', value));
    frame = requestAnimationFrame(tick);
  }
  player.addEventListener('playing', () => { if (!frame) frame = requestAnimationFrame(tick); });

  function markBroken(id) {
    broken.add(id);
    if (playingId === id) playingId = null;
    repaintChips();
  }

  player.addEventListener('ended', () => {
    playingId = null;
    repaintChips();
  });

  // ---------- start ----------

  function wireControls() {
    $('columns-by').addEventListener('change', (e) => { state.cols = e.target.value; fitSelect(e.target); update(); });
    $('colour-by').addEventListener('change', (e) => { state.colour = e.target.value; fitSelect(e.target); update(); });
    $('sort-by').addEventListener('change', (e) => { state.sort = e.target.value; fitSelect(e.target); update(); });
    // Fonts load after the first draw, and the phone layout changes the padding: size the dropdowns again.
    if (document.fonts) document.fonts.ready.then(fitViewSelects);
    matchMedia('(max-width: 720px)').addEventListener('change', fitViewSelects);
    // In the gallery, "/" jumps to search (the triage page uses it for its use case filter).
    if (GALLERY) {
      document.addEventListener('keydown', (e) => {
        // The physical key, so it works with an Asian input method switched on too.
        if (e.code !== 'Slash' || e.shiftKey || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target.closest && e.target.closest('input, select, textarea, [contenteditable]')) return;
        e.preventDefault();
        $('search').focus();
      });
    }
    $('search').addEventListener('input', (e) => { state.q = e.target.value.trim(); update(); filterBar.refresh(); });
    window.addEventListener('hashchange', () => { readHash(); buildControls(); render(); openLinkedClip(); });
    wireClipBar();
    wirePickBar();
    if ($('lang-switch')) I.mountSwitch($('lang-switch'));
    // A new language redraws in place: the view, the selection and playback stay. The filter bar is built
    // again with the new words (an open menu closes).
    document.addEventListener('langchange', () => {
      relabel();
      if (filterBar) { filterBar.destroy(); filterBar = null; }
      buildControls();
      update();
      if (hooks.onLangChange) hooks.onLangChange();
    });
  }

  // Shown labels: a built-in dimension's name in the page's language, or the label from clips.json.
  function relabel() {
    dims.forEach((d) => { d.label = I.dimLabel(d.key, d.name); });
  }

  // "Wave" was renamed "Batch": a list published before still has a `wave` field and dimension. Show
  // them as Batch, so the page reads the same whichever version published the list.
  function batchFromWave(data) {
    const declared = Array.isArray(data.dimensions) ? data.dimensions : [];
    if (declared.some((d) => d && d.key === 'batch') || !declared.some((d) => d && d.key === 'wave')) return data;
    return {
      ...data,
      dimensions: declared.map((d) => (d && d.key === 'wave' ? { ...d, key: 'batch', label: !d.label || d.label === 'Wave' ? 'Batch' : d.label } : d)),
      clips: (data.clips || []).map((c) => {
        if (!c || !('wave' in c)) return c;
        const { wave, ...rest } = c;
        return { ...rest, batch: wave };
      }),
    };
  }

  function setData(data) {
    if (!Array.isArray(data)) data = batchFromWave(data);
    const list = Array.isArray(data) ? data : (data.clips || []);
    clips = list
      .filter((c) => c && typeof c.title === 'string' && c.title.trim())
      .map((c, id) => ({ ...c, id }));
    const declared = Array.isArray(data.dimensions) ? data.dimensions : null;
    dims = declared
      ? declared.filter((d) => d && d.key).map((d) => ({ key: d.key, name: d.label || humanise(d.key), order: d.order, defaultSort: d.defaultSort === true }))
      : inferDims(clips);
    relabel();
  }

  // For the triage page: swap in edited data and redraw, keeping the current view and playback.
  window.clipBoard = {
    NONE,
    clips: () => clips,
    state: () => ({ ...state }),
    playingAudio: () => (playingId === null ? null : clips[playingId] && clips[playingId].audio),
    toggle: (audio) => { const clip = clips.find((c) => c.audio === audio); if (clip) toggle(clip); },
    // The triage page's selected clip moved (arrow keys, N, Esc): select only it, or nothing.
    pickOnly(audio) {
      if (!audio) { if (picked.size) setPicked(new Set(), null); return; }
      if (picked.size === 1 && picked.has(audio)) return;
      setPicked(new Set([audio]), { key: audio, col: null });
    },
    update(data) {
      const playing = this.playingAudio();
      setData(data);
      const next = clips.find((c) => c.audio === playing);
      playingId = next ? next.id : null;
      if (!next && playing) player.pause();
      broken.clear();
      readHash();
      buildControls();
      update();
    },
  };

  async function start() {
    I.apply();
    try {
      let data;
      if (hooks.load) {
        data = await hooks.load();
      } else {
        const res = await fetch(DATA_URL, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      }
      setData(data);
    } catch (err) {
      const message = $('message');
      message.hidden = false;
      message.textContent = t('board.loadFailed', { url: DATA_URL, error: err.message });
      return;
    }
    readHash();
    buildControls();
    wireControls();
    update();
    openLinkedClip();
  }

  start();
})();
