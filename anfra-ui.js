/*
 * anfra-ui-kit: the helpers every Data App in anfra's default look repeats, on the global AnfraUI.
 * Load with a plain <script> in <head>, after ECharts and before the page's own script, so the
 * dark class is set before the first paint. Reference: README.md.
 */
(() => {
  'use strict';
  const root = document.documentElement;
  const FONT = 'Inter Variable, Inter, system-ui, sans-serif';
  const byId = (id) => (typeof id === 'string' ? document.getElementById(id) : id);
  const el = (tag, props) => Object.assign(document.createElement(tag), props);

  // ---- Theme. Default: follow the OS. <html data-theme-source="host">: follow the host's
  // Anfra.theme and <html data-theme>, light otherwise. Either way the .dark class is kept in step.
  const themeListeners = [];
  const notify = () => themeListeners.forEach((listener) => listener());
  if (root.dataset.themeSource === 'host') {
    const sync = () => root.classList.toggle('dark', root.dataset.theme === 'dark');
    sync();
    new MutationObserver(() => { sync(); notify(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    const follow = (theme) => { if (theme?.scheme) root.dataset.theme = theme.scheme; };
    follow(window.Anfra?.theme);
    window.Anfra?.theme?.subscribe?.(follow);
  } else {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => root.classList.toggle('dark', dark.matches);
    sync();
    dark.addEventListener('change', () => { sync(); notify(); });
  }
  function onThemeChange (listener) { themeListeners.push(listener); }

  // ---- Charts (ECharts, hex colors from the CSS tokens).
  function chartTheme () {
    const css = getComputedStyle(root);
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
    textStyle: { color: theme.tooltip.text, fontSize: 12, fontFamily: FONT },
    extraCssText: 'border-radius: 6px; box-shadow: var(--shadow-e2);',
  });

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

  // The options every chart shares: no entry animation (the host pictures the page at any moment),
  // a generated description for screen readers, Inter on the canvas.
  const baseOption = () => ({ animation: false, aria: { enabled: true }, textStyle: { fontFamily: FONT } });

  // echarts.init, resized with the window.
  const charts = [];
  function chart (id) {
    const instance = echarts.init(byId(id));
    charts.push(instance);
    return instance;
  }
  window.addEventListener('resize', () => charts.forEach((instance) => instance.resize()));

  // ---- Numbers and dates. Values arrive as strings.
  function format ({ locale = 'en-US', currency = 'USD' } = {}) {
    const money = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
    const moneyShort = new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 });
    const count = new Intl.NumberFormat(locale);
    const change = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
    const minus = (text) => text.replace('-', '−'); // true minus sign
    const monthLabel = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const dayLabel = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return {
      money: (v) => money.format(v),
      moneyShort: (v) => moneyShort.format(v),
      count: (v) => count.format(v),
      change: (ratio) => minus(change.format(ratio)),
      periodLabel (iso, grain) {
        const date = new Date(iso);
        if (grain === 'week') return `Week of ${dayLabel.format(date)}`;
        if (grain === 'quarter') return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
        return monthLabel.format(date);
      },
      // The change vs last year, rounded before the sign is chosen.
      delta (current, previous) {
        if (current == null) return { note: 'Nothing to compare' };
        if (previous == null || Number(previous) === 0) return { note: 'No figure for last year' };
        const ratio = Math.round((Number(current) / Number(previous) - 1) * 1000) / 1000;
        if (ratio === 0) return { note: 'No change vs last year' };
        return { value: minus(change.format(ratio)), direction: ratio > 0 ? 'up' : 'down' };
      },
    };
  }

  // A period the data hasn't finished (latest: the last date with data) gets "to date" on its label.
  function isPartial (iso, grain, latest) {
    if (!latest) return false;
    const start = new Date(iso);
    const months = { month: 1, quarter: 3 }[grain];
    const end = months
      ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1))
      : new Date(start.getTime() + 7 * 86400000);
    return new Date(latest).getTime() < end.getTime() - 86400000;
  }

  // ---- States: loading (skeleton), updating (dimmed), empty and error (a message in the block).
  function message (title, detail) {
    const box = el('div', { className: 'message' });
    box.append(el('span', { textContent: title }));
    if (detail) box.append(el('span', { className: 'caption', textContent: detail }));
    return box;
  }

  // An error reads by who must act: the reader's access, their input, or the server, which gets a
  // Retry. execute() reruns only the queries that failed.
  function failure (app, query, title) {
    const { code, scope } = query.error;
    if (code === 'forbidden') return message('You don’t have access to this data');
    if (code === 'unauthenticated') return message('Sign in again to see this data');
    if (scope === 'server') {
      const box = message(title);
      const retry = el('button', { type: 'button', className: 'btn', textContent: 'Retry' });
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

  function renderStatus (app, query, { body, status, empty, error }) {
    const bodyEl = byId(body);
    const statusEl = byId(status);
    statusEl.replaceChildren();
    bodyEl.classList.toggle('is-updating', query.state === 'executing' && Boolean(query.result));
    if (query.state === 'executing' && !query.result) statusEl.append(el('div', { className: 'skeleton' }));
    else if (query.state === 'error') statusEl.append(failure(app, query, error));
    else if (query.state === 'success' && query.result.rows.length === 0) statusEl.append(message(empty));
    statusEl.classList.toggle('visible', statusEl.childElementCount > 0);
  }

  // A row of KPI tiles fed by one query's first row. Each tile: { id, value, previous, format,
  // goodWhen }: value and previous are row keys; goodWhen 'up', 'down' or null (neither).
  // The tiles' markup: .card.kpi > .kpi-label, .kpi-value#<id>, .kpi-delta#<id>-delta.
  const arrows = { up: '↑', down: '↓' };
  function renderKpis (app, query, tiles, { status, error, fmt = format() }) {
    const tileEls = tiles.map((tile) => byId(tile.id).closest('.kpi'));
    const statusEl = byId(status);
    statusEl.replaceChildren();
    statusEl.classList.toggle('visible', query.state === 'error');
    if (query.state === 'error') {
      tileEls.forEach((tile) => tile.classList.remove('is-updating'));
      statusEl.append(failure(app, query, error));
      return;
    }
    if (!query.result) {
      tiles.forEach((tile) => byId(tile.id).replaceChildren(el('div', { className: 'skeleton' })));
      return;
    }
    tileEls.forEach((tile) => tile.classList.toggle('is-updating', query.state === 'executing'));
    const row = query.result.rows[0] ?? {};
    for (const tile of tiles) {
      const value = row[tile.value];
      const deltaEl = byId(`${tile.id}-delta`);
      byId(tile.id).textContent = value == null ? 'No data' : tile.format(value);
      const d = fmt.delta(value, row[tile.previous]);
      if (d.note) { deltaEl.textContent = d.note; continue; }
      const pill = el('span', { className: 'delta-pill', textContent: `${arrows[d.direction]} ${d.value}` });
      pill.dataset.tone = tile.goodWhen == null ? '' : (d.direction === tile.goodWhen ? 'good' : 'bad');
      deltaEl.replaceChildren(pill, 'vs last year');
    }
  }

  // Logs each query's columns, first row and executed AQL once, on its first success.
  const logged = new Set();
  function logFirstResult (...queries) {
    for (const query of queries) {
      if (query.state !== 'success' || logged.has(query.name)) continue;
      logged.add(query.name);
      console.log(query.name, 'columns', query.result.columns, 'first row', query.result.rows[0],
        'executed AQL', query.result.debug?.executedAql);
    }
  }

  // ---- Controls.

  // A .segmented group: presses the clicked button, then calls onPick(button).
  function segmented (group, onPick) {
    const buttons = [...byId(group).querySelectorAll('button')];
    buttons.forEach((button) => button.addEventListener('click', () => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      onPick(button);
    }));
  }

  // A Basecoat multi-select that stays one 32px line: the chips that fit, then "+N" listing every
  // pick. Builds its markup in `mount` (an empty .control), loads the control's options, and calls
  // onChange(values) on every pick. Returns { values(), clear() }.
  const chevron = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const removeIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  let multiSelectCount = 0;
  function multiSelect (control, { mount, label, placeholder, noun = 'items', onChange }) {
    const id = `ms${++multiSelectCount}`;
    const host = byId(mount);
    host.innerHTML = `
      <span class="control-label" id="${id}-label"></span>
      <div class="multi-select">
        <div id="${id}-select" class="select">
          <button type="button" id="${id}-trigger" aria-haspopup="listbox" aria-expanded="false"
                  aria-controls="${id}-listbox" aria-labelledby="${id}-label ${id}-trigger">
            <span class="select-value"></span>${chevron}
          </button>
          <div id="${id}-popover" data-popover aria-hidden="true">
            <div role="listbox" id="${id}-listbox" aria-orientation="vertical" aria-multiselectable="true"
                 aria-labelledby="${id}-label"></div>
          </div>
          <input type="hidden" name="${id}" value="[]">
        </div>
        <div class="chips"></div>
      </div>
      <div class="picks-panel" role="group" hidden></div>`;
    const select = host.querySelector('.select');
    const field = host.querySelector('.multi-select');
    const chips = host.querySelector('.chips');
    const picks = host.querySelector('.picks-panel');
    const trigger = host.querySelector('button');
    host.querySelector('.control-label').textContent = label;
    host.querySelector('.select-value').textContent = placeholder;
    select.dataset.placeholder = placeholder;
    picks.setAttribute('aria-label', `Picked ${noun}`);
    let picked = [];

    // Basecoat's deferred script sets the select up after the page's own script has run, and only
    // then adds refresh(), so wait for its signal.
    const ready = select.dataset.selectInitialized
      ? Promise.resolve()
      : new Promise((resolve) => select.addEventListener('basecoat:initialized', resolve, { once: true }));
    Promise.all([control.loadOptions(), ready]).then(([options]) => {
      host.querySelector('[role="listbox"]').replaceChildren(...options.map((value) => {
        const option = el('div', { textContent: String(value) });
        option.setAttribute('role', 'option');
        option.dataset.value = String(value);
        return option;
      }));
      select.refresh();
    }).catch((err) => {
      // Say it in the field, not only in the console: an empty menu reads as "nothing to pick".
      host.querySelector('.select-value').textContent = `Couldn’t load ${noun}`;
      trigger.disabled = true;
      console.error(`Could not load ${noun}`, err);
    });

    function chipFor (value) {
      const chip = el('span', { className: 'chip', title: value }); // a cut chip can still be read
      const remove = el('button', { type: 'button', className: 'chip-remove', innerHTML: removeIcon });
      remove.setAttribute('aria-label', `Remove ${value}`);
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        const list = remove.closest('.chips, .picks-panel');
        const index = [...list.querySelectorAll('.chip-remove')].indexOf(remove);
        select.deselect(value); // updates Basecoat's state and fires its change event
        // The focused button went with its chip: focus the chip now in its place, else the field.
        const left = list.hidden ? [] : list.querySelectorAll('.chip-remove');
        (left[Math.min(index, left.length - 1)] ?? trigger).focus();
      });
      chip.append(el('span', { textContent: value }), remove);
      return chip;
    }

    function renderChips () {
      field.toggleAttribute('data-picked', picked.length > 0);
      const shownChips = picked.map(chipFor);
      const more = el('button', { type: 'button', className: 'chip-more', hidden: true });
      more.addEventListener('click', (event) => {
        event.stopPropagation();
        select.close();
        picks.hidden = !picks.hidden;
      });
      chips.replaceChildren(...shownChips, more);
      let shown = shownChips.length;
      while (chips.scrollWidth > chips.clientWidth && shown > 1) {
        shownChips[--shown].remove();
        more.hidden = false;
        more.textContent = `+${picked.length - shown}`;
        more.setAttribute('aria-label', `Show all ${picked.length} picked ${noun}`);
      }
      // One chip still too wide: let it shrink and end in an ellipsis.
      if (shown === 1 && chips.scrollWidth > chips.clientWidth) Object.assign(shownChips[0].style, { flex: '0 1 auto', minWidth: '0' });
      // The full list follows the picks while it is open, and closes once every pick fits the field.
      picks.replaceChildren(...picked.map(chipFor));
      if (more.hidden) picks.hidden = true;
    }

    trigger.addEventListener('click', () => { picks.hidden = true; });
    document.addEventListener('click', (event) => {
      if (!picks.hidden && !picks.contains(event.target)) picks.hidden = true;
    });
    // Escape closes the list and gives focus back to the "+N" that opened it.
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || picks.hidden) return;
      const wasInside = picks.contains(document.activeElement);
      picks.hidden = true;
      if (wasInside) chips.querySelector('.chip-more')?.focus();
    });
    select.addEventListener('change', (event) => {
      if (event.target !== select) return; // a search input's own change bubbles here too
      picked = Array.isArray(event.detail.value) ? event.detail.value : [];
      renderChips();
      onChange?.(picked);
    });
    return { values: () => picked };
  }

  window.AnfraUI = {
    FONT, onThemeChange, chartTheme, tooltipStyle, tooltipHtml, axisStyle, baseOption, chart,
    format, isPartial, message, failure, renderStatus, renderKpis, logFirstResult, segmented, multiSelect,
  };
})();
