/* theme.js */
// Light by default. Dark is opt-in only: data-theme="dark" on <html>, set here from the host's
// theme (Anfra.theme) or by anything else on the page. Never from prefers-color-scheme.
// Keeps Basecoat's .dark class in step, and calls onThemeChange() listeners so charts redraw.
const themeListeners = [];
function onThemeChange (listener) { themeListeners.push(listener); }
(() => {
  const root = document.documentElement;
  const sync = () => root.classList.toggle('dark', root.dataset.theme === 'dark');
  sync();
  new MutationObserver(() => { sync(); themeListeners.forEach((listener) => listener()); })
    .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const follow = (theme) => { if (theme?.scheme) root.dataset.theme = theme.scheme; };
  follow(window.Anfra?.theme);
  window.Anfra?.theme?.subscribe?.(follow);
})();

/* chart-kit.js */
// ECharts helpers on the --chart-* tokens. ECharts can't parse oklch, so the tokens are hex.
const CHART_FONT = 'Inter Variable, Inter, system-ui, sans-serif';

function chartTheme () {
  const css = getComputedStyle(document.documentElement);
  const get = (name) => css.getPropertyValue(name).trim();
  return {
    text: get('--chart-text'),
    grid: get('--chart-grid'),
    context: get('--chart-context'),
    cat: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => get(`--chart-cat-${n}`)),
    tooltip: { bg: get('--chart-tooltip-bg'), text: get('--chart-tooltip-text'), border: get('--chart-tooltip-border') },
  };
}

// ECharts' tooltip is a white box: theme it, and confine it, since a card clips overflow.
const tooltipStyle = (theme) => ({
  confine: true, transitionDuration: 0,
  backgroundColor: theme.tooltip.bg, borderColor: theme.tooltip.border, borderWidth: 1, padding: [6, 8],
  textStyle: { color: theme.tooltip.text, fontSize: 12, fontFamily: CHART_FONT },
  extraCssText: 'border-radius: 6px; box-shadow: var(--shadow-e2);',
});

// rows: [{ name, color, value }], value already formatted. hint: a line under them, or nothing.
function tooltipHtml (title, rows, hint) {
  const esc = echarts.format.encodeHTML;
  return `<div class="tt"><div class="tt-title">${esc(title)}</div>`
    + rows.map((row) => `<div class="tt-row"><span class="tt-swatch" style="background:${row.color}"></span>`
      + `<span>${esc(row.name)}</span><span class="tt-value">${esc(row.value)}</span></div>`).join('')
    + (hint ? `<div class="tt-hint">${esc(hint)}</div>` : '') + '</div>';
}

function axisStyle (theme) {
  return {
    axisLabel: { color: theme.text, fontSize: 12 },
    axisLine: { lineStyle: { color: theme.grid } },
    axisTick: { show: false },
    splitLine: { show: false },
  };
}

// Two lines that end close together print their end labels ("This year", "Last year") on top of
// each other. Call after setOption: where both end at the same point and their ends are less than
// `gap` px apart, the upper line's label moves up and the lower one's down until they clear.
function separateEndLabels (chart, gap = 18) {
  const series = chart.getOption().series;
  const ends = series.map((s, i) => {
    if (s.type !== 'line' || !s.endLabel?.show) return null;
    const values = s.data.map((d) => (d != null && typeof d === 'object' ? d.value : d));
    let at = values.length - 1;
    while (at >= 0 && values[at] == null) at -= 1;
    return at < 0 ? null : { i, at, y: chart.convertToPixel({ seriesIndex: i }, [at, values[at]])[1] };
  }).filter(Boolean);
  if (ends.length !== 2 || ends[0].at !== ends[1].at) return;
  const [upper, lower] = ends[0].y <= ends[1].y ? ends : [ends[1], ends[0]];
  const push = (gap - (lower.y - upper.y)) / 2;
  if (push <= 0) return;
  chart.setOption({ series: series.map((_, i) => (i === upper.i ? { endLabel: { offset: [0, -push] } }
    : i === lower.i ? { endLabel: { offset: [0, push] } } : {})) });
}

// Resize every chart with the window.
function resizeWithWindow (...charts) {
  window.addEventListener('resize', () => charts.forEach((chart) => chart.resize()));
}

/* format.js */
// One formatter per kind of number. Values arrive as strings. en-US and USD: change both here
// for a dataset in another currency.
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const moneyShort = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const count = new Intl.NumberFormat('en-US');
const change = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const minus = (text) => text.replace('-', '−'); // true minus sign
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function periodLabel (iso, grain) {
  const date = new Date(iso);
  if (grain === 'week') return `Week of ${dayLabel.format(date)}`;
  if (grain === 'quarter') return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
  return monthLabel.format(date);
}

// A period the data hasn't finished gets "to date" on its label.
function isPartial (iso, grain, latest) {
  if (!latest) return false;
  const start = new Date(iso);
  const months = { month: 1, quarter: 3 }[grain];
  const end = months
    ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1))
    : new Date(start.getTime() + 7 * 86400000);
  return new Date(latest).getTime() < end.getTime() - 86400000;
}

// The change vs the comparison, rounded before the sign is chosen.
function delta (current, previous, against = 'last year') {
  if (current == null) return { note: 'Nothing to compare' };
  if (previous == null || Number(previous) === 0) return { note: `No figure for ${against}` };
  const ratio = Math.round((Number(current) / Number(previous) - 1) * 1000) / 1000;
  if (ratio === 0) return { note: `No change vs ${against}` };
  return { value: minus(change.format(ratio)), direction: ratio > 0 ? 'up' : 'down' };
}
const arrows = { up: '↑', down: '↓' };

/* states.js */
// Each block's states, in its loaded size (createStates(app)):
// loading a skeleton, updating the old result dimmed, empty and error a message.
function createStates (app) {
  const logged = new Set();
  const reported = new WeakSet(); // each failure reaches the log once, not on every render

  function message (title, detail) {
    const box = Object.assign(document.createElement('div'), { className: 'message' });
    box.append(Object.assign(document.createElement('span'), { textContent: title }));
    if (detail) box.append(Object.assign(document.createElement('span'), { className: 'caption', textContent: detail }));
    return box;
  }

  // An error reads by who must act: the reader's access, their input, or the server, which gets
  // a Retry. execute() reruns only the queries that failed.
  function failure (query, title) {
    const { code, scope } = query.error;
    if (!reported.has(query.error)) {
      reported.add(query.error);
      console.error(`${query.name} failed`, query.error);
    }
    if (code === 'forbidden') return message('You don’t have access to this data');
    if (code === 'unauthenticated') return message('Sign in again to see this data');
    if (scope === 'server') {
      const box = message(title);
      const retry = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Retry' });
      retry.dataset.variant = 'outline';
      // Ignore clicks while the retry runs: a second click would send the same queries again.
      retry.addEventListener('click', () => {
        if (retry.getAttribute('aria-busy') === 'true') return;
        retry.setAttribute('aria-busy', 'true');
        app.execute();
      });
      box.append(retry);
      return box;
    }
    return message(title, query.error.message);
  }

  // A chart block: <section class="chart-body" id=bodyId> holding the chart and <div class="status" id=statusId>.
  function renderStatus (query, bodyId, statusId, emptyText, errorTitle) {
    const body = document.getElementById(bodyId);
    const el = document.getElementById(statusId);
    el.replaceChildren();
    body.classList.toggle('is-updating', query.state === 'executing' && Boolean(query.result));
    if (!query.result && query.state !== 'error') {
      el.append(Object.assign(document.createElement('div'), { className: 'skeleton' }));
    } else if (query.state === 'error') {
      el.append(failure(query, errorTitle));
    } else if (query.state === 'success' && query.result.rows.length === 0) {
      el.append(message(emptyText));
    }
    el.classList.toggle('visible', el.childElementCount > 0);
  }

  // The real row keys, value types and the AQL that ran, once per query.
  function logFirstResult (query) {
    if (query.state !== 'success' || logged.has(query.name)) return;
    logged.add(query.name);
    console.log(query.name, 'columns', query.result.columns, 'first row', query.result.rows[0],
      'executed AQL', query.result.debug?.executedAql);
  }

  return { message, failure, renderStatus, logFirstResult };
}

/* kpi.js */
// KPI tiles (kpi-tile.html) for one single-row query.
// renderKpis(query, states, statusId, errorTitle, tiles), each tile
// { id, value: (row) => v, previous: (row) => v, format: (v) => text, goodWhen: 'up' | 'down' | null,
//   against?: 'last year', note?: () => text }. A note replaces the change: say why it can't be compared.
function setKpi (id, value, format, previous, goodWhen, against = 'last year', note = null) {
  const valueEl = document.getElementById(id);
  const deltaEl = document.getElementById(`${id}-delta`);
  const d = note ? { note } : delta(value, previous, against);
  valueEl.textContent = value == null ? 'No data' : format(value);
  if (d.note) {
    deltaEl.textContent = d.note;
    return;
  }
  const pill = Object.assign(document.createElement('span'), { className: 'delta-pill', textContent: `${arrows[d.direction]} ${d.value}` });
  pill.dataset.tone = goodWhen == null ? '' : (d.direction === goodWhen ? 'good' : 'bad');
  deltaEl.replaceChildren(pill, `vs ${against}`);
}

function renderKpis (query, states, statusId, errorTitle, tiles) {
  const els = document.querySelectorAll(`.kpi[data-anfra-query="${query.name}"]`);
  const status = document.getElementById(statusId);
  status.replaceChildren();
  status.classList.toggle('visible', query.state === 'error');
  if (query.state === 'error') {
    els.forEach((tile) => tile.classList.remove('is-updating'));
    status.append(states.failure(query, errorTitle));
    return;
  }
  if (!query.result) {
    tiles.forEach(({ id }) => {
      document.getElementById(id).replaceChildren(Object.assign(document.createElement('div'), { className: 'skeleton' }));
    });
    return;
  }
  els.forEach((tile) => tile.classList.toggle('is-updating', query.state === 'executing'));
  const row = query.result.rows[0] ?? {};
  tiles.forEach((t) => setKpi(t.id, t.value(row), t.format, t.previous(row), t.goodWhen, t.against, t.note?.()));
}

/* segmented.js */
// A segmented control: one button pressed at a time. onPick(button) runs after the press moves.
function wireSegmented (selector, onPick) {
  const buttons = document.querySelectorAll(selector);
  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      onPick(button);
    });
  });
}

/* multi-select.js */
// The multi-select of multi-select.html: chips that fit, then "+N" listing every pick, and a search
// box over the list.
// createMultiSelect({ id, plural, loadOptions?: () => Promise<values>, format?: (value) => text, onChange: (values) => void })
// returns { values, clear(), setOptions(values), fail(err) }. Wire the filter in onChange: setCondition,
// then app.execute(). clear() empties the picks without calling onChange, for a Reset that sets every
// filter, then runs once. Without loadOptions the list waits for setOptions(), which may be called
// again whenever the options change (a list narrowed by another filter): picks no longer offered are
// dropped, and onChange is called with the picks left. fail(err) says in the field that they didn't load.
// format names a value in the list and its chip (and search matches that name); values stay as read.
function createMultiSelect ({ id, plural, loadOptions, format = String, onChange }) {
  const select = document.getElementById(`${id}-select`);
  const list = document.getElementById(`${id}-listbox`);
  const trigger = document.getElementById(`${id}-trigger`);
  const field = select.closest('.multi-select');
  const chipsEl = document.getElementById(`${id}-chips`);
  const picksEl = document.getElementById(`${id}-picks`);
  const popover = document.getElementById(`${id}-popover`);
  const search = document.getElementById(`${id}-search`);
  const removeIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  const state = { values: [] };
  let muted = false; // clear() is under way: no onChange

  // Basecoat's deferred script sets the select up after this script's own DOMContentLoaded
  // listeners, and only then adds refresh(), so wait for its signal.
  const ready = select.dataset.selectInitialized
    ? Promise.resolve()
    : new Promise((resolve) => select.addEventListener('basecoat:initialized', resolve, { once: true }));
  // Basecoat's refresh() keeps the stored picks still in the list and drops the others, unannounced.
  function fill (options) {
    list.replaceChildren(...options.map((value, i) => {
      const option = document.createElement('div');
      option.setAttribute('role', 'option');
      option.id = `${id}-option-${i}`;
      option.dataset.value = String(value);
      option.textContent = format(value);
      return option;
    }));
    trigger.disabled = false;
    select.refresh();
    applySearch(); // an open menu keeps its search over the new list
    const kept = Array.isArray(select.value) ? select.value : [];
    if (kept.length === state.values.length) return;
    state.values = kept;
    renderChips();
    if (!muted) onChange(state.values);
  }
  function fail (err) {
    // Say it in the field, not only in the console: an empty menu reads as "none".
    select.querySelector('.select-value').textContent = `Couldn’t load ${plural}`;
    trigger.disabled = true;
    console.error(`Could not load ${plural}`, err);
  }
  if (loadOptions) Promise.all([loadOptions(), ready]).then(([options]) => fill(options)).catch(fail);

  function chipFor (value) {
    const chip = Object.assign(document.createElement('span'), { className: 'chip' });
    const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'chip-remove', innerHTML: removeIcon });
    const name = format(value);
    remove.setAttribute('aria-label', `Remove ${name}`);
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      const holder = remove.closest('.chips, .picks-panel');
      const index = [...holder.querySelectorAll('.chip-remove')].indexOf(remove);
      select.deselect(value); // updates Basecoat's state and fires its change event
      // The focused button went with its chip: focus the chip now in its place, else the field.
      const left = holder.hidden ? [] : holder.querySelectorAll('.chip-remove');
      (left[Math.min(index, left.length - 1)] ?? trigger).focus();
    });
    chip.title = name; // a chip cut to an ellipsis can still be read
    chip.append(Object.assign(document.createElement('span'), { textContent: name }), remove);
    return chip;
  }

  // The list hangs from its control's right edge: a control that starts a row would push it off the
  // window's left edge, so shift it back in (8px clear), and off the right edge the same way.
  function placePicks () {
    picksEl.style.right = '';
    const right = (picksEl.offsetParent || field).getBoundingClientRect().right; // its control, right: 0
    const vw = document.documentElement.clientWidth;
    const left = right - picksEl.offsetWidth;
    const shift = left < 8 ? 8 - left : right > vw - 8 ? vw - 8 - right : 0;
    if (shift) picksEl.style.right = `${-shift}px`;
  }

  function renderChips () {
    const picked = state.values;
    field.toggleAttribute('data-picked', picked.length > 0);
    const chips = picked.map(chipFor);
    const more = Object.assign(document.createElement('button'), { type: 'button', className: 'chip-more', hidden: true });
    more.addEventListener('click', (event) => {
      event.stopPropagation();
      select.close();
      picksEl.hidden = !picksEl.hidden;
      if (!picksEl.hidden) placePicks();
    });
    chipsEl.replaceChildren(...chips, more);
    let shown = chips.length;
    while (chipsEl.scrollWidth > chipsEl.clientWidth && shown > 1) {
      chips[--shown].remove();
      more.hidden = false;
      more.textContent = `+${picked.length - shown}`;
      more.setAttribute('aria-label', `Show all ${picked.length} picked ${plural}`);
    }
    // One chip still too wide: let it shrink and end in an ellipsis.
    if (shown === 1 && chipsEl.scrollWidth > chipsEl.clientWidth) Object.assign(chips[0].style, { flex: '0 1 auto', minWidth: '0' });
    // The full list follows the picks while it is open, and closes once every pick fits the field.
    picksEl.replaceChildren(...picked.map(chipFor));
    if (more.hidden) picksEl.hidden = true;
  }

  trigger.addEventListener('click', () => { picksEl.hidden = true; });
  document.addEventListener('click', (event) => {
    if (!picksEl.hidden && !picksEl.contains(event.target)) picksEl.hidden = true;
  });
  // Escape closes the list and gives focus back to the "+N" that opened it.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || picksEl.hidden) return;
    const wasInside = picksEl.contains(document.activeElement);
    picksEl.hidden = true;
    if (wasInside) chipsEl.querySelector('.chip-more')?.focus();
  });
  select.addEventListener('change', (event) => {
    if (event.target !== select) return; // a search input's own change bubbles here too
    state.values = Array.isArray(event.detail.value) ? event.detail.value : [];
    renderChips();
    if (!muted) onChange(state.values);
  });

  // ---- Search: typing hides the options that don't match; arrows move through the rest ----
  const shown = () => [...list.querySelectorAll('[role="option"]:not([aria-hidden="true"])')];
  let active = null;
  function setActive (option) {
    list.querySelectorAll('[role="option"].active').forEach((o) => o.classList.remove('active'));
    active = option;
    if (option) {
      option.classList.add('active');
      option.scrollIntoView({ block: 'nearest' });
      search.setAttribute('aria-activedescendant', option.id);
    } else search.removeAttribute('aria-activedescendant');
  }
  function applySearch () {
    const term = search.value.trim().toLocaleLowerCase();
    list.querySelectorAll('[role="option"]').forEach((option) => {
      if (term && !option.textContent.toLocaleLowerCase().includes(term)) option.setAttribute('aria-hidden', 'true');
      else option.removeAttribute('aria-hidden');
    });
    setActive(term ? shown()[0] ?? null : null);
  }
  search.addEventListener('input', applySearch);
  // The pointer moves Basecoat's highlight: Enter then picks what is highlighted.
  list.addEventListener('mousemove', () => { active = list.querySelector('[role="option"].active'); });
  search.addEventListener('keydown', (event) => {
    const options = shown();
    const at = options.indexOf(active);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length) setActive(options[event.key === 'ArrowDown' ? Math.min(at + 1, options.length - 1) : Math.max(at - 1, 0)]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = active ?? options[0];
      if (option) select.toggle(option.dataset.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      select.close(); // focus goes back to the field
    }
  });
  // Each opening starts from the whole list, with the cursor in the search box.
  new MutationObserver(() => {
    if (popover.getAttribute('aria-hidden') !== 'false') return;
    search.value = '';
    applySearch();
    requestAnimationFrame(() => search.focus());
  }).observe(popover, { attributes: true, attributeFilter: ['aria-hidden'] });
  // Basecoat puts focus on the field after a click on an option: keep it in the search box.
  list.addEventListener('click', () => {
    if (popover.getAttribute('aria-hidden') === 'false') search.focus();
  });

  state.clear = () => {
    muted = true;
    try { if (select.selectNone) select.selectNone(); } finally { muted = false; }
    state.values = [];
    renderChips();
  };
  state.setOptions = (options) => ready.then(() => fill(options));
  state.fail = fail;
  return state;
}

/* date-range.js */
// A custom date range (date-range.css): a panel under a trigger, such as a "Custom" button in a
// period control, with From and To dates bounded by the data's first and last day, Apply and Cancel.
// createDateRange({ trigger, min, max, value: () => ({ start, end }), onApply: ({ start, end }) => void })
// Dates are 'YYYY-MM-DD'. The panel opens on value(); onApply gets only a valid range, and the
// trigger's pressed state stays the caller's. Returns { open(), close(), toggle() }.
// The trigger's .control (position: relative) holds the panel.
function createDateRange ({ trigger, min, max, value, onApply }) {
  const day = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const show = (s) => day.format(new Date(`${s}T00:00:00Z`));
  const panel = document.createElement('div');
  panel.className = 'date-range-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Custom period');
  panel.dataset.anfraRender = 'skip';
  panel.innerHTML = `
    <div class="dr-fields">
      <label class="dr-field"><span class="control-label">From</span><input type="date" class="input" required></label>
      <label class="dr-field"><span class="control-label">To</span><input type="date" class="input" required></label>
    </div>
    <p class="caption dr-hint">Data covers ${show(min)} – ${show(max)}.</p>
    <p class="dr-error" role="alert" hidden></p>
    <div class="dr-actions">
      <button type="button" class="btn" data-variant="ghost" data-dr="cancel">Cancel</button>
      <button type="button" class="btn" data-dr="apply">Apply</button>
    </div>`;
  trigger.closest('.control').append(panel);
  const [from, to] = panel.querySelectorAll('input');
  const error = panel.querySelector('.dr-error');
  [from, to].forEach((input) => { input.min = min; input.max = max; });
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  function open () {
    const { start, end } = value();
    from.value = start;
    to.value = end;
    error.hidden = true;
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    from.focus();
  }
  function close (refocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (refocus) trigger.focus();
  }
  // A typed date can fall outside min and max, which the inputs only suggest: check here.
  function problem (start, end) {
    if (!start || !end) return 'Enter both dates.';
    if (start < min || end > max) return `Choose dates from ${show(min)} to ${show(max)}.`;
    if (start > end) return 'The start must be on or before the end.';
    return null;
  }
  function apply () {
    const message = problem(from.value, to.value);
    error.textContent = message ?? '';
    error.hidden = !message;
    if (message) return;
    close(true);
    onApply({ start: from.value, end: to.value });
  }

  panel.querySelector('[data-dr="apply"]').addEventListener('click', apply);
  panel.querySelector('[data-dr="cancel"]').addEventListener('click', () => close(true));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') { event.preventDefault(); apply(); }
    if (event.key === 'Escape') { event.stopPropagation(); close(true); }
  });
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
  return { open, close: () => close(), toggle: () => (panel.hidden ? open() : close()) };
}

/* filter-bar.js */
// The filter panel of filter-bar.css: marks the bar "stuck" once the page scrolls past the
// sentinel just above it. stickyFilterBar('filters')
function stickyFilterBar (id) {
  const bar = document.getElementById(id);
  const sentinel = bar.previousElementSibling;
  const mark = () => bar.classList.toggle('stuck', sentinel.getBoundingClientRect().top < 0);
  document.addEventListener('scroll', mark, { passive: true, capture: true }); // whichever element scrolls
  mark();
}

// Reset filters is dimmed while there is nothing to reset: isChanged() says whether any filter or
// selection differs from its default, read again on every change in the app. aria-disabled, not
// disabled, so the button keeps focus after a click; a click while it is dimmed does nothing.
// resetFiltersButton(app, 'reset-filters', () => currentKey !== DEFAULT_PERIOD || ..., reset)
function resetFiltersButton (app, id, isChanged, reset) {
  const button = document.getElementById(id);
  const sync = () => {
    let changed = true;
    try { changed = isChanged(); } catch { /* keep it usable if the check fails */ }
    button.setAttribute('aria-disabled', String(!changed));
  };
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    reset();
    sync();
  });
  app.subscribe(sync);
  sync();
}

/* widget-menu.js */
// A widget's "…" menu, from Ecommerce Overview's download menu and widget actions: one button in the
// widget's tools that opens a menu of what the reader can do with the widget, each item only where
// the host installed its plugin and the reader may use it:
//   Download CSV        the widget's query, every row, with the filters on screen (query.export)
//   Download PNG        the widget as shown (Anfra.render); a KPI tile adds a picture of its whole row
//   View underlying data  the records behind every row the widget shows (query.menu)
//   Inspect             the host's Inspect panel at the widget's query (query.inspect(), anfra 0.24+)
// Each acts on the widget's own query, so it follows the filters, the selection and the grain on screen.
//
// Markup, in a widget's .card-tools (a KPI tile: kpi-tile.html):
//   <div class="wm" data-anfra-render="skip" data-query="<query name>" data-block="<block>"
//        data-title="<title>" data-measure="<result column>" hidden></div>
// A KPI tile adds data-csv-title (its CSV holds every figure of its query) and data-also-container
// (a picture of the whole row). createWidgetMenus({ appTitle, queries: { name: query } }) mounts every .wm.
//
// Basecoat's .dropdown-menu gives the keys (arrows, Home, End, Enter, Space, Esc), one menu open at a
// time, and a click outside closing it; Basecoat's #toaster gives appToast().
//
// A right-click on one figure lists the records behind it alone:
//   menuOnChart(chart, query, measure)   // ECharts with a category axis: the period or bar under the pointer
//   menuOnTable('<table id>', query, measure)   // data-table.js: the row, for the clicked figure's measure

// A toast in Basecoat's #toaster: it lasts 3s, or 5s for an error. Made now, so Basecoat's deferred
// script sets it up on DOMContentLoaded.
const appToaster = Object.assign(document.createElement('div'), { id: 'toaster', className: 'toaster' });
appToaster.dataset.anfraRender = 'skip';
document.body.append(appToaster);
function appToast (text, isError = false) {
  const esc = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  appToaster.toast?.({ category: isError ? 'error' : 'info', title: esc });
}

const WM_MORE_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>';
const WM_ICONS = {
  download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  picture: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  records: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 10v10"/></svg>',
  inspect: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/></svg>',
};

// The host draws its records menu (query.menu) at the event's pointer. A key press, or a click made
// from the keyboard, has none: menuEventAt(e, el) gives a click under el's bottom-left corner instead,
// else e itself. menuEventAt(e, tile) for a tile's Enter, as Ecommerce Overview's KPI figures do.
function menuEventAt (e, el) {
  if (e && e.detail !== 0 && (e.clientX || e.clientY)) return e;
  const r = el.getBoundingClientRect();
  return new MouseEvent('click', { clientX: r.left, clientY: r.bottom + 4, bubbles: true });
}

// The plugin installed (Anfra.plugins), or the host's older flag for it (Anfra.features).
const wmHas = (name) => Boolean((Anfra.plugins && Anfra.plugins.has(name)) || Anfra.features?.[name]);
const wmHasRows = (query) => Boolean(query && query.result && query.result.rows.length);

function createWidgetMenus ({ appTitle, queries }) {
  const canExportData = Boolean(Anfra.user?.permissions?.canExportData);
  const canExport = wmHas('export') && canExportData;
  const canRender = wmHas('render') && typeof Anfra.render === 'function' && canExportData;
  const canRecords = wmHas('view-underlying-data');
  let canInspect = wmHas('inspect');
  const rowsFormat = new Intl.NumberFormat('en-US');

  const item = (act, icon, label, note) =>
    `<button type="button" role="menuitem" data-act="${act}">${WM_ICONS[icon]}<span>${label}<small>${note}</small></span></button>`;

  function mount (root) {
    const query = queries[root.dataset.query];
    if (!query) return;
    const title = root.dataset.title;
    const csvTitle = root.dataset.csvTitle || title;
    const also = root.dataset.alsoContainer;
    const isTile = Boolean(also);
    const node = root.dataset.block ? { block: root.dataset.block } : { container: root.dataset.container };
    const measure = root.dataset.measure || undefined;
    const downloads = [
      canExport && typeof query.export === 'function'
        && item('csv', 'download', 'Download CSV', `${isTile ? 'Every figure in the row' : 'Every row'}, as filtered`),
      canRender && item('png', 'picture', 'Download PNG', 'As shown'),
      canRender && also && item('png-all', 'picture', 'Download PNG of the row', 'Every figure, as shown'),
    ].filter(Boolean);
    const actions = [
      canRecords && typeof query.menu === 'function' && item('records', 'records', 'View underlying data', 'Records behind the figures'),
      canInspect && typeof query.inspect === 'function' && item('inspect', 'inspect', 'Inspect', 'Query, fields and trust checks'),
    ].filter(Boolean);
    if (!downloads.length && !actions.length) return;
    const sep = downloads.length && actions.length ? '<hr role="separator">' : '';
    // Basecoat's dropdown menu: its button, then its popover holding the menu
    root.innerHTML = `<div class="dropdown-menu"><button type="button" class="dl-btn" aria-haspopup="menu"`
      + ` data-tooltip="More" data-side="bottom" data-align="end">${WM_MORE_ICON}</button>`
      + `<div data-popover aria-hidden="true" data-align="end"><div role="menu">`
      + `${downloads.join('')}${sep}${actions.join('')}</div></div></div>`;
    const btn = root.querySelector('.dl-btn');
    btn.setAttribute('aria-label', `More: ${title}`);
    root.querySelector('[role="menu"]').setAttribute('aria-label', title);
    // An id per item, for Basecoat's aria-activedescendant on the button
    const id = `wm-${root.dataset.block || root.dataset.container}`;
    root.querySelectorAll('[data-act]').forEach((b) => { b.id = `${id}-${b.dataset.act}`; });
    root.hidden = false;

    async function download (act) {
      btn.disabled = true;
      btn.classList.add('busy');
      btn.setAttribute('aria-busy', 'true');
      try {
        // An export runs the query again for every row, with the filters, selection, grain and sort on screen.
        if (act === 'csv') {
          const file = await query.export({ filename: `${appTitle} - ${csvTitle}` });
          appToast(`Downloading ${file.filename} · ${rowsFormat.format(file.rowCount)} rows`);
        } else {
          const target = act === 'png-all' ? { container: also } : node;
          const picture = await Anfra.render({ ...target, format: 'png', filename: `${appTitle} - ${act === 'png-all' ? csvTitle : title}` });
          appToast(`Downloading ${picture.filename}`);
        }
      } catch (err) {
        console.error(`[download] ${act} ${title}`, err);
        appToast(`Couldn’t download ${title}: ${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.classList.remove('busy');
        btn.removeAttribute('aria-busy');
        btn.focus();
      }
    }

    // Basecoat closes the menu after a pick
    async function run (act, e) {
      if (act === 'records') {
        if (!wmHasRows(query)) return appToast(`No data in ${title} to list`);
        // The host draws its menu at the pointer; from a key press, under the button.
        if (!query.menu(menuEventAt(e, btn), query.result.rows, { measure })) appToast(`No underlying data to list for ${title}`);
      } else if (act === 'inspect') {
        if (!(await query.inspect())) {
          // false: this host has no panel after all
          canInspect = false;
          document.querySelectorAll('.wm [data-act="inspect"]').forEach((x) => {
            if (!x.nextElementSibling && x.previousElementSibling?.matches('hr')) x.previousElementSibling.remove();
            x.remove();
          });
          appToast('This page has no Inspect panel here');
        }
      } else await download(act);
    }

    // Basecoat's Esc closes the menu but lets the key through, and anfra serve's shell then leaves the
    // app: keep it here while a menu is open.
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') e.preventDefault();
    }, true);
    root.querySelector('[role="menu"]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) run(b.dataset.act, e);
    });
  }

  document.querySelectorAll('.wm').forEach(mount);
}

function menuOnChart (chart, query, measure) {
  if (!wmHas('view-underlying-data')) return;
  chart.getZr().on('contextmenu', (e) => {
    const at = [e.offsetX, e.offsetY];
    if (!wmHasRows(query) || !chart.containPixel('grid', at)) return;
    const axis = chart.getOption().xAxis[0].type === 'category' ? 0 : 1;   // a horizontal bar chart's categories are on y
    const index = Math.round(chart.convertFromPixel({ gridIndex: 0 }, at)[axis]);
    const row = query.result.rows[index];
    if (row && query.menu(e.event, row, { measure })) chart.dispatchAction({ type: 'hideTip' });   // the tooltip would cover it
  });
}

function menuOnTable (table, query, measure) {
  if (!wmHas('view-underlying-data')) return;
  document.getElementById(table).addEventListener('contextmenu', (e) => {
    const tr = e.target.closest('tbody tr[data-row]');
    const row = tr && wmHasRows(query) && query.result.rows[Number(tr.dataset.row)];
    if (!row) return;
    // The clicked figure's measure (Orders lists orders), else the table's own
    const key = e.target.closest('td')?.dataset.key;
    const isMeasure = query.result.columns?.some((c) => c.name === key && c.models);
    query.menu(e, row, { measure: isMeasure ? key : measure });
  });
}

/* info-popover.js */
// Info popovers: a widget's title, underlined dashed, opens a card on how to read the widget. Hover
// (mouse), focus or a tap opens it; moving away, Esc or a click elsewhere closes it.
//
// createInfoPopovers({
//   '<data-anfra-block>': { title, body: string | () => string },  // body is HTML, read each time it opens
// })
// The trigger is the block's .info-term: wrap the title's text in <span class="info-term">, so the
// trust badge and other controls in the h2 stay outside it.
//
// attachInfoPopover(el, () => ({ title, body }), { action?, compact? }): the same card on any element
// (a table's column header). action: false leaves Enter, Space and a click to the element's own
// action (a sort): hover and focus still open the card, which then describes it. compact: the
// smaller card, for a one-line definition.
// createHoverCard(className): the card both use (trust.js too), one per kind for the page, fixed to
// the window so a card's overflow doesn't clip it, placed by the element it belongs to and kept inside
// the window. Basecoat's .popover opens only on a click and is clipped by a card. Returns
// { pop, attach(el, fill, { action? }), refresh(), close() }: fill(pop, el) draws the card each time it
// opens, and refresh() draws the open one again.
function createHoverCard (className) {
  const pop = document.createElement('div');
  pop.className = `hover-card ${className}`;
  pop.id = className;
  pop.setAttribute('role', 'dialog');
  pop.dataset.anfraRender = 'skip';
  document.body.append(pop);
  const triggers = new WeakMap(); // element -> { fill, action }
  let openEl = null;
  let timer;

  function place () {
    const r = openEl.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const left = Math.min(Math.max(8, r.left - 8), document.documentElement.clientWidth - w - 8); // inside the scrollbar
    const below = r.bottom + 8;
    const top = below + h > window.innerHeight - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : below;
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(8, top)}px`;
  }
  function refresh () {
    if (!openEl) return;
    triggers.get(openEl).fill(pop, openEl);
    place();
  }
  function open (el) {
    clearTimeout(timer);
    if (openEl && openEl !== el) close();
    openEl = el;
    if (triggers.get(el).action) el.setAttribute('aria-expanded', 'true');
    else el.setAttribute('aria-describedby', pop.id);
    pop.classList.add('open');
    refresh();
  }
  function close () {
    clearTimeout(timer);
    if (!openEl) return;
    if (triggers.get(openEl).action) openEl.setAttribute('aria-expanded', 'false');
    else openEl.removeAttribute('aria-describedby');
    openEl = null;
    pop.classList.remove('open');
  }
  const closeSoon = () => { clearTimeout(timer); timer = setTimeout(close, 150); };
  pop.addEventListener('pointerenter', () => clearTimeout(timer));
  pop.addEventListener('pointerleave', closeSoon);
  pop.addEventListener('click', (e) => e.stopPropagation());
  pop.addEventListener('toggle', () => openEl && place(), true); // a <details> opened: the card may need to move up
  document.addEventListener('click', close);
  window.addEventListener('resize', close);
  document.addEventListener('scroll', () => openEl && place(), { passive: true, capture: true });
  // Esc closes the card; focus stays on its element, for a keyboard user
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openEl) close(); });

  function attach (el, fill, { action = true } = {}) {
    triggers.set(el, { fill, action });
    if (action) {
      if (el.tagName !== 'BUTTON') {
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (openEl === el) close(); else open(el);
        });
      }
      el.setAttribute('aria-haspopup', 'dialog');
      el.setAttribute('aria-expanded', 'false');
      el.setAttribute('aria-controls', pop.id);
      el.addEventListener('click', (e) => { // a tap on a touch screen, or a button's Enter or Space
        e.stopPropagation();
        if (openEl === el && e.pointerType !== 'mouse') close(); else open(el);
      });
    }
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(timer); timer = setTimeout(() => open(el), 120); } });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') closeSoon(); });
    el.addEventListener('focus', () => open(el));
    el.addEventListener('blur', (e) => { if (!pop.contains(e.relatedTarget)) closeSoon(); });
  }
  return { pop, attach, refresh, close };
}

// The info card, made on first use
let infoCard = null;
function attachInfoPopover (el, get, { action = true, compact = false } = {}) {
  infoCard = infoCard || createHoverCard('info-pop');
  infoCard.attach(el, (pop) => {
    const { title, body } = get();
    pop.setAttribute('aria-label', title);
    pop.classList.toggle('compact', compact);
    pop.innerHTML = `<h3>${title}</h3>${body}`;
  }, { action });
}

function createInfoPopovers (widgets) {
  Object.entries(widgets).forEach(([block, w]) => {
    const btn = document.querySelector(`[data-anfra-block="${block}"] .info-term`);
    btn.dataset.block = block;
    attachInfoPopover(btn, () => ({ title: w.title, body: typeof w.body === 'function' ? w.body() : w.body }));
  });
}

/* trust.js */
// Trust badges, from Ecommerce Overview: a seal by each widget's title for how far its numbers trace
// back to the semantic layer. Hover, focus or a tap opens a card: the level, "What we checked", and
// each number the widget shows (what it means, how it's worked out, where it comes from, with the
// AQL, definition, fields and tables under Technical details, from anfra's lineage where the host
// has it), with an Inspect button where the host has the panel (query.inspect(), anfra 0.24+).
//
// createTrustBadges({
//   app, dataset,
//   widgets: { '<data-anfra-block>': { query, desc, measures: [{ key, label, additive? }],
//              dim?, noun?: string | () => string, rowLabel?: (row) => string } },
//   filters: [{ filter, field, label, describe? }], // the page's controls, for "Filters applied":
//                                               // describe: () => text, what it is set to, on hover
//   crossFilters: [{ query, label, describe? }], // queries whose selection filters the others
//   meanings: { key: 'What it means' },         // when the dataset has no description
//   formatValue: (key, value, { short }) => string,
// })
// Needs info-popover.js (its hover card). The badge goes in the block's .kpi-label, else its h2. Returns { meaning(query, key) }: what a
// measure means, as the card says it (the Dataset's description, else meanings), for other widgets' help.
function createTrustBadges ({ app, dataset, widgets, filters = [], crossFilters = [], meanings = {}, formatValue }) {
  // The levels and their tests are the Inspect plugin's (anfra web/sdk/src/plugins/inspect/model/trust.ts),
  // for the widget's own query: 1 no dataset, 2 on the semantic layer but failed or not back yet,
  // 3 on the semantic layer and back, 4 endorsed (nothing is, until the SDK reports endorsement).
  const LEVELS = {
    1: { tone: 'error', name: 'Unverified', plain: 'Not from the shared data, so they can’t be checked.' },
    2: { tone: 'warn', name: 'Incomplete', plain: {
      failed: 'The data didn’t load: numbers may be missing.',
      loading: 'Still loading.',
    } },
    3: { tone: 'ok', name: 'Verified', plain: 'From the shared data, worked out the agreed way.' },
    4: { tone: 'ok', name: 'Endorsed', plain: 'Verified and approved by the data team.' },
  };
  const KIND_TAGS = { metric: 'Official metric', shifted: 'Official metric, last year', field: 'Standard data', adhoc: 'Custom calculation' };
  // A whole expression that is another, shifted in time: its group is the other one
  const SHIFTED = /^([\s\S]+?)\s*\|\s*relative_period\(\s*[\w.]+\s*,\s*interval\([^()]*\)\s*\)$/;
  // One aggregate of a defined field: count_distinct(customers, customers.id)
  const FIELD_AGGREGATE = /^\w+\(\s*(?:\w+\s*,\s*)?\w+\.\w+\s*\)$/;
  const isName = (expr) => /^[A-Za-z_]\w*$/.test(expr);
  const queries = [...new Set(Object.values(widgets).map((w) => w.query))];
  let canInspect = typeof queries[0]?.inspect === 'function' && Boolean(Anfra.plugins && Anfra.plugins.has('inspect'));
  const INSPECT_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/></svg>';
  const CHEVRON = '<svg class="chev" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4.5 3L7.5 6L4.5 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SEAL = 'M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z';

  // A query's measures as its AQL writes them: { revenue: 'revenue', orders: 'count(orders.id)' }
  function measureExprs (query) {
    const block = /measures\s*\{([\s\S]*?)\}/.exec(query.declaration.aql);
    const out = {};
    if (!block) return out;
    let depth = 0, part = '';
    for (const ch of `${block[1]},`) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        const at = part.indexOf(':');
        if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
        part = '';
      } else part += ch;
    }
    return out;
  }

  // What a measure is, by its result column: a Dataset metric, the same metric a year earlier, an
  // aggregate of a defined field (a year earlier too), or ad hoc (the query's own expression).
  function measureKind (query, key, expr) {
    const base = SHIFTED.exec(expr)?.[1];
    if (base && isName(base)) return 'shifted';
    if (base && FIELD_AGGREGATE.test(base)) return 'field';
    const column = query.result && query.result.columns.find((c) => c.name === key);
    if (!column) return isName(expr) ? 'metric' : 'field';
    if (column.adhoc) return 'adhoc';
    return column.modelId || column.aggregation ? 'field' : 'metric';
  }
  // The widget's measures, each with its expression and kind
  function measuresOf (w) {
    const exprs = measureExprs(w.query);
    return w.measures.map((x) => {
      const expr = exprs[x.key] || x.key;
      return { ...x, expr, kind: measureKind(w.query, x.key, expr) };
    });
  }
  const baseMetric = (x) => (x.kind === 'shifted' ? SHIFTED.exec(x.expr)[1] : x.expr);

  function widgetTrust (w) {
    const q = w.query;
    if (!q.declaration.dataset) return { level: 1, text: 'declares no dataset' };
    if (q.state === 'error') return { level: 2, text: 'failed' };
    if (q.state !== 'success') return { level: 2, text: 'loading' };
    return { level: 3, text: 'ok', custom: measuresOf(w).filter((x) => x.kind === 'adhoc').length };
  }
  // A custom calculation keeps level 3, as in the Inspect plugin, but the level's name says it is there.
  const levelName = (trust) => LEVELS[trust.level].name
    + (trust.custom ? ` · ${trust.custom} custom calculation${trust.custom === 1 ? '' : 's'}` : '');
  function levelMeaning (trust, total) {
    const { plain } = LEVELS[trust.level];
    if (trust.level === 2) return plain[trust.text === 'failed' ? 'failed' : 'loading'];
    if (!trust.custom) return plain;
    const which = total === 1 ? 'this number' : trust.custom === total ? `all ${total} numbers` : `${trust.custom} of ${total} numbers`;
    return `From the shared data, but ${which} ${trust.custom === 1 ? 'is a custom calculation' : 'are custom calculations'} written for this page.`;
  }

  // The page's filters on this widget's query, each { label, text }: text adds what it is set to.
  // A widget's own selection doesn't filter it.
  function activeFilters (query) {
    const out = filters.filter(({ filter }) => (filter.condition?.values || []).length > 0)
      .map((f) => ({ label: f.label, text: f.describe ? `${f.label}: ${f.describe()}` : f.label }));
    for (const c of crossFilters) {
      if (c.query !== query && c.query.selectedRows.length && !out.some((f) => f.label === c.label)) {
        out.push({ label: c.label, text: c.describe ? `${c.label}: ${c.describe()}` : c.label });
      }
    }
    return out;
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const barsHTML = (level, cls = '') => `<span class="bars ${cls} tone-${LEVELS[level].tone}" aria-hidden="true">${
    [1, 2, 3, 4].map((n) => `<i class="${n <= level ? 'on' : ''}"></i>`).join('')}</span>`;
  // The badge: a seal. Checked at 3, filled at 4, hollow while the query runs, ! when it failed, × off the semantic layer.
  function sealHTML (trust) {
    const marks = {
      1: '<path d="m15 9-6 6M9 9l6 6"/>',
      2: trust.text === 'failed' ? '<path d="M12 8v4M12 16h.01"/>' : '',
      3: '<path d="m9 12 2 2 4-4"/>',
      4: '<path d="m9 12 2 2 4-4" stroke="var(--card)"/>',
    };
    const tone = trust.level === 2 && trust.text !== 'failed' ? 'idle' : LEVELS[trust.level].tone;
    return `<svg class="seal tone-${tone}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${SEAL}"${trust.level === 4 ? ' fill="currentColor"' : ''}/>${marks[trust.level]}</svg>`;
  }

  // ---- What the catalog says about the metrics, where the host has anfra's lineage ----
  const catalog = { metrics: {}, models: {}, upstream: {}, file: null, datasetLabel: null };
  const norm = (s) => String(s || '').replace(/\s+/g, '');
  function readLineage (result) {
    for (const r of result.results || []) {
      const dg = r.diagram;
      if (!dg) continue;
      const matched = new Set(dg.matched || []);
      const fields = [];
      for (const card of dg.cards || []) {
        const p = card.props || {};
        if (card.type === 'aml.dataset') {
          catalog.file = p.file_path;
          catalog.datasetLabel = p.label;
          for (const s of card.sections || []) for (const n of s.nodes) {
            if (n.type === 'aml.metric') catalog.metrics[n.props.name || n.props.fqn.split('.').pop()] = n.props;
          }
        }
        if (card.type === 'aml.model') {
          catalog.models[p.name || p.fqn] = p;
          for (const s of card.sections || []) for (const n of s.nodes) if (matched.has(n.id)) fields.push(n.props.fqn);
        }
      }
      catalog.upstream[r.target.child] = { fields, tables: (dg.cards || []).filter((c) => c.type === 'aml.model').map((c) => c.props.fqn) };
    }
  }
  const sameMetric = (expr) => Object.entries(catalog.metrics).find(([, p]) => norm(p.definition) === norm(expr))?.[0];

  async function loadCatalog () {
    if (!(Anfra.plugins && Anfra.plugins.has('lineage') && typeof Anfra.lineage === 'function')) return;
    try {
      const exprs = new Set();
      for (const q of queries) for (const e of Object.values(measureExprs(q))) exprs.add(SHIFTED.test(e) ? SHIFTED.exec(e)[1] : e);
      readLineage(await Anfra.lineage([...exprs].filter(isName).map((child) => ({ parent: dataset, child }))));
      const twins = [...exprs].map(sameMetric).filter((n) => n && !catalog.upstream[n]);
      if (twins.length) readLineage(await Anfra.lineage(twins.map((child) => ({ parent: dataset, child }))));
      card.refresh();
    } catch (err) {
      console.warn('[trust] lineage', err);
    }
  }

  // ---- Plain words for the card ----
  // What a query's measure means: its metric's description in the Dataset, else the page's meanings
  function meaningOf (query, key) {
    const expr = measureExprs(query)[key] || key;
    const base = SHIFTED.test(expr) ? SHIFTED.exec(expr)[1] : expr;
    const p = catalog.metrics[base];
    return (p && p.description) || meanings[key] || meanings[base] || '';
  }
  const humanize = (name) => String(name).replace(/_/g, ' ');
  const modelName = (id) => (catalog.models[id] && catalog.models[id].label) || humanize(id).replace(/^./, (c) => c.toUpperCase());
  const listWords = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  function sourcesOf (x, column) {
    const up = catalog.upstream[baseMetric(x)];
    if (x.kind === 'metric' || x.kind === 'shifted') return up ? listWords(up.tables.map(modelName)) : '';
    return column && column.modelId ? modelName(column.modelId) : '';
  }
  function howOf (x, column) {
    if (x.kind === 'shifted') return 'The same metric, for the same dates a year earlier.';
    if (x.kind === 'field' && SHIFTED.test(x.expr)) return 'The same number, for the same dates a year earlier.';
    if (x.kind === 'adhoc') return 'Written for this page, not an official metric.';
    if (x.kind !== 'field' || !column || !column.modelId) return '';
    const what = humanize(modelName(column.modelId)).toLowerCase();
    const agg = column.aggregation || '';
    if (agg === 'count') return `Counts the ${what}.`;
    if (/distinct/.test(agg)) return `Counts the different ${what}, each once.`;
    if (agg === 'sum') return `Adds up ${humanize(column.fieldName)} across ${what}.`;
    return `${agg} of ${humanize(column.fieldName)} across ${what}.`;
  }
  const num = (v) => (v == null ? null : Number(v));
  function measureStats (w, x) {
    const rows = w.query.result && w.query.result.rows;
    if (!rows || !rows.length) return null;
    const fmt = (v, short) => (v == null ? 'No data' : formatValue(x.key, v, { short }));
    if (rows.length === 1) return { short: fmt(rows[0][x.key], true), value: fmt(rows[0][x.key], false) };
    const vals = rows.map((r) => num(r[x.key]));
    const present = vals.map((v, i) => [v, i]).filter(([v]) => v != null);
    if (!present.length) return { short: '', value: 'No data' };
    const hi = present.reduce((a, b) => (b[0] > a[0] ? b : a))[1];
    const lo = present.reduce((a, b) => (b[0] < a[0] ? b : a))[1];
    const additive = x.additive !== false;
    const total = present.reduce((a, [v]) => a + v, 0);
    const noun = typeof w.noun === 'function' ? w.noun() : (w.noun || 'rows');
    const label = (r) => (w.rowLabel ? w.rowLabel(r) : String(r[w.dim] ?? '(none)'));
    return {
      short: additive ? fmt(total, true) : '',
      value: [`${w.query.hasMore ? 'Top ' : ''}${rows.length} ${noun}`, additive && `${fmt(total, false)} in total`].filter(Boolean).join(', '),
      high: `${label(rows[hi])}, ${fmt(vals[hi], true)}`,
      low: `${label(rows[lo])}, ${fmt(vals[lo], true)}`,
    };
  }

  const codeList = (items) => items.map((x) => `<code>${esc(x)}</code>`).join(' ');
  const factsHTML = (rows) => rows.filter(([, html]) => html).map(([label, html]) => `<dt>${label}</dt><dd>${html}</dd>`).join('');

  function metricHTML (w, x) {
    const column = w.query.result && w.query.result.columns.find((c) => c.name === x.key);
    const stats = measureStats(w, x);
    const official = x.kind === 'metric' || x.kind === 'shifted';
    const p = official ? catalog.metrics[baseMetric(x)] : null;
    const up = official ? catalog.upstream[baseMetric(x)] : null;
    const twin = !official && sameMetric(x.expr);
    const twinLabel = twin && (catalog.metrics[twin].label || humanize(twin));
    const sources = sourcesOf(x, column);
    const business = factsHTML([
      ['What it means', esc(meaningOf(w.query, x.key))],
      ['How it’s worked out', esc(howOf(x, column))],
      ['Comes from', sources && `${esc(sources)} data`],
      [stats && stats.high ? 'On this chart' : 'Value', stats && esc(stats.value)],
      ['Highest', stats && stats.high && esc(stats.high)],
      ['Lowest', stats && stats.low && esc(stats.low)],
      ['Good to know', twin && `Matches the official <b>${esc(twinLabel)}</b> metric.`],
    ]);
    const technical = factsHTML([
      ['In the query', `<code>${esc(x.key)}: ${esc(x.expr)}</code>`],
      ['Definition', p && `<code>${esc(String(p.definition).trim())}</code>`],
      ['Field', x.kind === 'field' && column && column.modelId && `<code>${esc(`${column.modelId}.${column.fieldName}`)}</code>, ${esc(column.aggregation || '')}`],
      ['Same as', twin && `<code>${esc(twin)}</code>`],
      ['Built from', up && up.fields.length && codeList(up.fields)],
      ['Tables', up ? up.tables.length && codeList(up.tables.map((m) => catalog.models[m]?.table_name || m))
        : column && catalog.models[column.modelId] && codeList([catalog.models[column.modelId].table_name])],
      ['Defined in', p && catalog.file && `<code>${esc(catalog.file)}</code>`],
      ['Type', column && esc(column.semantic_type)],
    ]);
    return `<details class="tp-metric" data-key="m-${esc(x.key)}"><summary>${CHEVRON}<span class="m-name">${esc(x.label)}</span>`
      + `<span class="m-tag ${x.kind === 'adhoc' ? 'adhoc' : ''}">${KIND_TAGS[x.kind]}</span><span class="m-val">${esc((stats && stats.short) || '')}</span></summary>`
      + `<dl>${business}</dl>`
      + `<details class="tp-tech" data-key="m-${esc(x.key)}-tech"><summary>${CHEVRON}Technical details</summary><dl>${technical}</dl></details>`
      + '</details>';
  }

  function cardHTML (block) {
    const w = widgets[block];
    const q = w.query;
    const trust = widgetTrust(w);
    const level = LEVELS[trust.level];
    const measures = measuresOf(w);
    const applied = activeFilters(q);
    const title = document.querySelector(`[data-anfra-block="${block}"]`).dataset.anfraLabel;
    const check = (state, label, val, full = val) =>
      `<li class="${state}"><span class="mark">${state === 'bad' ? '✕' : state === 'no' ? '—' : '✓'}</span><span>${label}</span><span class="v" title="${esc(full)}">${esc(val)}</span></li>`;
    const all = measures.length;
    const official = measures.filter((x) => x.kind === 'metric' || x.kind === 'shifted').length;
    const custom = measures.filter((x) => x.kind === 'adhoc').length;
    const loaded = trust.level === 2 ? (trust.text === 'failed' ? 'Failed' : 'Loading…') : 'Yes';
    return `
      <div class="tp-head"><p class="tp-title">${esc(title)}</p>${canInspect ? `<button type="button" class="dl-btn tp-inspect" data-tooltip="Inspect" data-side="bottom" data-align="end" aria-label="Inspect ${esc(title)}">${INSPECT_ICON}</button>` : ''}</div>
      <p class="tp-desc">${esc(w.desc)}</p>
      <div class="tp-card">
        <div class="tp-level">${barsHTML(trust.level, 'lg')}<div class="tone-${level.tone}"><small>Trust level ${trust.level} of 4</small><b>${levelName(trust)}</b></div></div>
        <p class="tp-meaning">${esc(levelMeaning(trust, measures.length))}</p>
        <details class="tp-why" data-key="why"><summary>${CHEVRON}What we checked</summary>
          <ul class="tp-checks">
            ${check(q.declaration.dataset ? 'yes' : 'bad', 'Shared data', catalog.datasetLabel || q.declaration.dataset || 'No')}
            ${check(trust.level === 2 ? (trust.text === 'failed' ? 'bad' : 'no') : 'yes', 'Data loaded', loaded)}
            ${check(official === all ? 'yes' : 'no', 'Official metrics', official === all ? 'All' : `${official} of ${all}`)}
            ${check(custom ? 'no' : 'yes', 'Custom calculations', custom ? `${custom} of ${all}` : 'None')}
            ${check(applied.length ? 'yes' : 'no', 'Filters applied', applied.length ? applied.map((f) => f.label).join(', ') : 'None',
              applied.length ? applied.map((f) => f.text).join('; ') : 'None')}
            ${check('no', 'Approved by data team', 'Not yet')}
          </ul>
        </details>
      </div>
      <div class="tp-caption">${all === 1 ? 'The number' : `The numbers · ${all}`}</div>
      <div class="tp-metrics">${measures.map((x) => metricHTML(w, x)).join('')}</div>`;
  }

  // ---- One card for the page (info-popover.js's hover card), drawn for the badge it opens from ----
  const card = createHoverCard('trust-pop');
  const pop = card.pop;
  // Draw the card, keeping which sections are open while it shows the same widget
  function renderCard (pop, badge) {
    const same = pop.dataset.block === badge.dataset.block;
    const open = same ? new Set([...pop.querySelectorAll('details[open]')].map((d) => d.dataset.key)) : new Set();
    pop.setAttribute('aria-label', badge.getAttribute('aria-label'));
    pop.dataset.block = badge.dataset.block;
    pop.innerHTML = cardHTML(badge.dataset.block);
    pop.querySelectorAll('details').forEach((d) => { d.open = open.has(d.dataset.key); });
  }
  pop.addEventListener('click', async (e) => {
    if (!e.target.closest('.tp-inspect')) return;
    const query = widgets[pop.dataset.block].query;
    card.close();
    // false: this host has no panel after all, so no card shows the button again
    if (!(await query.inspect())) canInspect = false;
  });

  function updateBadge (badge) {
    const trust = widgetTrust(widgets[badge.dataset.block]);
    const label = `Trust level ${trust.level}, ${levelName(trust)}`;
    if (badge.getAttribute('aria-label') !== label) {
      badge.setAttribute('aria-label', label);
      badge.innerHTML = sealHTML(trust);
    }
  }
  const badges = Object.keys(widgets).map((block) => {
    const el = document.querySelector(`[data-anfra-block="${block}"]`);
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'trust';
    badge.dataset.block = block;
    badge.dataset.anfraRender = 'skip';
    (el.querySelector('.kpi-label') || el.querySelector('h2')).append(badge);
    card.attach(badge, renderCard);
    updateBadge(badge);
    return badge;
  });
  // Each render: the badges follow their query's state, and an open card its numbers
  app.subscribe(() => {
    badges.forEach(updateBadge);
    card.refresh();
  });
  loadCatalog();
  return { meaning: meaningOf };
}

/* data-table.js */
// Data tables (data-table.css), as Ecommerce Overview's Top products: one query's rows, a header
// per column, sortable figures (query.setSort, then a run) and a bar beside the main figure.
//
// const table = createDataTable({
//   app, query, table: '<table id>', label: 'Revenue by country',
//   sort: { field, direction },          // the AQL's own sort, marked on load
//   columns: [{
//     key, label,                        // key: the result column (a sort names it)
//     num?: true, sortable?: true,       // figures align right; a sortable header is a button
//     bar?: true,                        // a bar beside the figure, against the column's largest
//     className?: 'name' | 'muted',      // name: a bold first column, truncated with a tooltip
//     value: (row) => string | Node,     // the cell's text, or an element (changeCell)
//     sub?: (row) => string,             // a muted second line under it (a product's category)
//     title?: (row) => string,           // a tooltip, for a name the cell may truncate
//     info?: () => ({ title, body }),    // what the figure means, on the header's hover or focus
//                                        // (info-popover.js's card; body is HTML)
//     narrow?: false,                    // left out of a narrow table (a phone), so the columns that
//   }],                                  // matter most (the change) fit without a sideways scroll
//   select?: { fields: ['country'] },    // rows cross-filter the page (app.mapCrossFilter from query):
//                                        // a click, Enter or Space adds a row or takes it out
// })
// table.render() in the page's render: the header's arrows and the rows of query.result. The
// block's loading, empty and error states are states.renderStatus's, over a .chart-body.
// A sort is the table's own view: Reset filters leaves it.
// With select, the picked rows are highlighted and the others dimmed. Rows match by the select fields'
// values, not by object, so a picked row stays picked when a sort brings a new result.
function createDataTable ({ app, query, table, label, columns, sort, select }) {
  const el = document.getElementById(table);
  el.classList.add('data-table');
  el.setAttribute('aria-label', label);
  let current = { ...sort };

  const thead = document.createElement('thead');
  const head = document.createElement('tr');
  columns.forEach((col) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.className = [col.num && 'num', col.narrow === false && 'wide-only'].filter(Boolean).join(' ');
    // A header with a definition underlines its label; a sortable one keeps the click for its sort
    const info = col.info && typeof attachInfoPopover === 'function';
    const label = info ? Object.assign(document.createElement('span'), { className: 'th-info', textContent: col.label }) : col.label;
    if (!col.sortable) {
      th.append(label);
      if (info) attachInfoPopover(label, col.info, { compact: true });
    } else {
      th.dataset.sort = col.key;
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'th-sort' });
      btn.append(label, Object.assign(document.createElement('span'), { className: 'arrow' }));
      if (info) attachInfoPopover(btn, col.info, { action: false, compact: true });
      btn.querySelector('.arrow').setAttribute('aria-hidden', 'true');
      btn.addEventListener('click', () => {
        // A first click sorts largest first; the next one flips it.
        current = current.field === col.key
          ? { field: col.key, direction: current.direction === 'desc' ? 'asc' : 'desc' }
          : { field: col.key, direction: 'desc' };
        query.setSort([current]);
        render();
        app.execute();
      });
      th.append(btn);
    }
    head.append(th);
  });
  thead.append(head);
  const tbody = document.createElement('tbody');
  el.replaceChildren(thead, tbody);

  const rowKey = (row) => JSON.stringify(select.fields.map((f) => row[f]));
  function toggle (row) {
    const keys = new Set(query.selectedRows.map(rowKey));
    const key = rowKey(row);
    if (keys.has(key)) keys.delete(key); else keys.add(key);
    query.select(query.result.rows.filter((r) => keys.has(rowKey(r))), { fields: select.fields });
    app.execute();
  }
  if (select) {
    el.classList.add('is-selectable');
    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-row]');
      if (tr && query.result) toggle(query.result.rows[Number(tr.dataset.row)]);
    });
    tbody.addEventListener('keydown', (e) => {
      const tr = e.target.closest('tr[data-row]');
      if (!tr || (e.key !== 'Enter' && e.key !== ' ') || !query.result) return;
      e.preventDefault();
      toggle(query.result.rows[Number(tr.dataset.row)]);
    });
  }

  function renderHeader () {
    head.querySelectorAll('th[data-sort]').forEach((th) => {
      const on = th.dataset.sort === current.field;
      th.querySelector('.arrow').textContent = on ? (current.direction === 'desc' ? ' ↓' : ' ↑') : '';
      th.setAttribute('aria-sort', on ? (current.direction === 'desc' ? 'descending' : 'ascending') : 'none');
    });
  }

  function render () {
    renderHeader();
    if (!query.result) return;
    const rows = query.result.rows;
    const picked = select ? new Set(query.selectedRows.map(rowKey)) : new Set();
    // A row toggled from the keyboard keeps the focus once the rows are drawn again
    const focused = select && tbody.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const max = Object.fromEntries(columns.filter((c) => c.bar).map((c) =>
      [c.key, Math.max(0, ...rows.map((r) => Number(r[c.key]) || 0))]));
    tbody.replaceChildren(...rows.map((row, i) => {
      const tr = document.createElement('tr');
      tr.dataset.row = String(i);   // its row in query.result (widget-menu.js menuOnTable)
      if (select) {
        const key = rowKey(row);
        tr.dataset.key = key;
        tr.tabIndex = 0;
        tr.setAttribute('aria-selected', String(picked.has(key)));
        tr.classList.toggle('is-selected', picked.has(key));
        tr.classList.toggle('is-dimmed', picked.size > 0 && !picked.has(key));
      }
      columns.forEach((col) => {
        const td = document.createElement('td');
        td.className = [col.num && 'num', col.className, col.narrow === false && 'wide-only'].filter(Boolean).join(' ');
        td.dataset.key = col.key;
        const content = col.value(row);
        if (col.bar) {
          const cell = Object.assign(document.createElement('div'), { className: 'bar-cell' });
          const track = Object.assign(document.createElement('div'), { className: 'bar-track' });
          const fill = Object.assign(document.createElement('div'), { className: 'bar-fill' });
          fill.style.width = `${max[col.key] ? ((Number(row[col.key]) || 0) / max[col.key]) * 100 : 0}%`;
          track.append(fill);
          track.setAttribute('aria-hidden', 'true');
          cell.append(track, Object.assign(document.createElement('span'), { textContent: content }));
          td.append(cell);
        } else if (col.sub) {
          td.append(Object.assign(document.createElement('span'), { className: 'cell-main', textContent: content }),
            Object.assign(document.createElement('span'), { className: 'cell-sub', textContent: col.sub(row) }));
        } else if (content instanceof Node) {
          td.append(content);
        } else {
          td.textContent = content;
        }
        if (col.title) td.title = col.title(row);
        tr.append(td);
      });
      return tr;
    }));
    if (focused) [...tbody.rows].find((tr) => tr.dataset.key === focused)?.focus({ preventScroll: true });
  }

  renderHeader();
  return { render };
}

// A table's change against a comparison: a pill like a KPI's (format.js's delta, kpi.css's
// .delta-pill), or a muted dash when there is nothing to compare, its reason as the tooltip.
// note: a reason that replaces the change (last year's data is partial).
function changeCell (current, previous, { goodWhen = 'up', against = 'last year', note = null } = {}) {
  const d = note ? { note } : delta(current, previous, against);
  if (d.note) {
    const dash = Object.assign(document.createElement('span'), { className: 'no-change', textContent: '—', title: d.note });
    dash.setAttribute('aria-label', d.note);
    return dash;
  }
  const pill = Object.assign(document.createElement('span'), { className: 'delta-pill', textContent: `${arrows[d.direction]} ${d.value}` });
  pill.dataset.tone = goodWhen == null ? '' : (d.direction === goodWhen ? 'good' : 'bad');
  pill.setAttribute('aria-label', `${d.direction === 'up' ? 'Up' : 'Down'} ${d.value} vs ${against}`);
  return pill;
}

/* leaderboard.js */
// A leaderboard (leaderboard.css), from Ecommerce Overview: one row per name, the name in a bar
// sized to its figure, the figure in a column at the right and, optionally, its change.
//
// const board = createLeaderboard({
//   app, query, mount: '<element id>', label: 'Revenue by category',
//   key: 'category',                       // the dimension a row names (and selects on)
//   none: 'No category',                   // the name of a row whose key is null
//   value: 'revenue',                      // the measure the bar and figure show
//   format: (v) => text,                   // the figure in the row
//   fullFormat?: (v) => text,              // the figure as read out (aria-label)
//   change?: (row) => Node,                // a cell after the figure (data-table.js's changeCell)
//   select?: true,                         // rows cross-filter the page (app.mapCrossFilter from query)
// })
// board.render() in the page's render. The block's loading, empty and error states are
// states.renderStatus's, over a .chart-body. Rows are buttons, kept and updated in place by name,
// so a click keeps the keyboard focus and the bars glide to their new widths. With select, a click,
// Enter or Space adds a row to the selection or takes it out; the others dim.
function createLeaderboard ({ app, query, mount, label, key, none = '(none)', value, format, fullFormat = format, change, select = true }) {
  const el = document.getElementById(mount);
  el.classList.add('leaderboard');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);
  const nameOf = (row) => (row[key] == null ? none : String(row[key]));

  function toggle (name) {
    const rows = query.result?.rows ?? [];
    const keys = new Set(query.selectedRows.map(nameOf));
    if (keys.has(name)) keys.delete(name); else keys.add(name);
    query.select(rows.filter((r) => keys.has(nameOf(r))), { fields: [key] });
    app.execute();
  }

  function render () {
    if (!query.result) return;
    const rows = query.result.rows;
    const picked = new Set(query.selectedRows.map(nameOf));
    const max = Math.max(0, ...rows.map((r) => Number(r[value]) || 0));
    const existing = new Map([...el.children].map((row) => [row.dataset.key, row]));
    const next = rows.map((r, i) => {
      const name = nameOf(r);
      let row = existing.get(name);
      if (!row) {
        row = Object.assign(document.createElement(select ? 'button' : 'div'), { className: 'lb-row' });
        if (select) {
          row.type = 'button';
          row.addEventListener('click', () => toggle(name));
        }
        row.dataset.key = name;
        row.innerHTML = '<span class="lb-name"><span class="lb-bar"></span><span class="lb-label"></span></span><span class="lb-value num"></span>'
          + (change ? '<span class="lb-change num"></span>' : '');
        row.querySelector('.lb-label').textContent = name;
        row.title = name;
      }
      row.dataset.row = String(i); // its row in query.result (a right-click's records)
      const on = picked.has(name);
      row.classList.toggle('is-selected', on);
      row.classList.toggle('is-dimmed', picked.size > 0 && !on);
      if (select) row.setAttribute('aria-pressed', String(on));
      const v = r[value];
      row.setAttribute('aria-label', `${name}, ${v == null ? 'no data' : fullFormat(v)}`);
      row.querySelector('.lb-bar').style.width = `${max ? ((Number(v) || 0) / max) * 100 : 0}%`;
      row.querySelector('.lb-value').textContent = v == null ? 'No data' : format(v);
      if (change) row.querySelector('.lb-change').replaceChildren(change(r));
      return row;
    });
    // Re-attach only when the rows or their order changed: moving a focused row would drop focus
    const same = next.length === el.children.length && next.every((row, i) => el.children[i] === row);
    if (!same) el.replaceChildren(...next);
  }

  return { render };
}
