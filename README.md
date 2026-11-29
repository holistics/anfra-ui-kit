# anfra-ui-kit

anfra's default Data App look as two shared files on jsDelivr, so an app (and the agent writing it)
carries only its own queries, markup and charts. `example.html` is a complete app on the kit.

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/holistics/anfra-ui-kit@0.1.0/anfra-ui.css"
  integrity="sha384-9t101hcPM+Phb3DyJMRHv0Ot11/c/Rw5HHA4XzDJBMpupXkq7BRURHFlFbG1bd9V" crossorigin="anonymous">           <!-- after basecoat.cdn.min.css -->
<script src="https://cdn.jsdelivr.net/gh/holistics/anfra-ui-kit@0.1.0/anfra-ui.js"
  integrity="sha384-NHSDUmhSP1fXwkS0DhLMbdZOmlLYMbVAFFgJECfsTZwFP80tDcqc6WMo+f1wHv8O" crossorigin="anonymous"></script>    <!-- in <head>, after echarts, no defer -->
```

Pin the version. A new version is a new tag, so an app never changes under its reader.

## CSS: classes

| Class | Use |
|---|---|
| `.page` | the page: max 1280px, 24px padding, 16px gaps |
| `.page-header` > `.title-block` (`h1`, `p.caption`) + `.page-controls` | title left, page controls right |
| `.control` > `.control-label` + control | a labelled page control |
| `.segmented` > `button[aria-pressed]` | a 32px segmented control |
| `.row` > `.span-3/4/6/8/9/12` | the 12-column grid (spans work only in a `.row`) |
| `.row.kpis`, `.row.charts` | KPI row (2 per line under 720px), chart row (stacks under 900px) |
| `.card` > `header` (`h2`, controls) | a block; a control in its header gives the row's headers 32px |
| `.card.kpi` > `.kpi-label`, `.kpi-value.num#<id>`, `.kpi-delta.num#<id>-delta` | a KPI tile |
| `.chart-body` > `.chart` + `.status` | a chart (320px) with its state overlay |
| `.num` | tabular figures, no wrap |
| `.caption` | 12px muted text |

Tokens (CSS variables, light on `:root`, dark on `.dark`): Basecoat's (`--background`, `--card`,
`--primary`, `--muted-foreground`, `--border`…) plus `--weak`, `--sunken`, `--success-text`,
`--error-text` and their `-container`s, `--shadow-e1` (rest), `--shadow-e2` (float), and chart hex
colors `--chart-text`, `--chart-grid`, `--chart-context`, `--chart-cat-1`…`8`. Restyle by
overriding a variable in the page's own `<style>`.

## JS: `AnfraUI`

| Call | Does |
|---|---|
| `format({ locale, currency })` | `{ money, moneyShort, count, change, periodLabel(iso, grain), delta(current, previous) }` |
| `isPartial(iso, grain, latest)` | whether a period ends after the last date with data ("to date") |
| `chart(id)` | `echarts.init`, resized with the window |
| `chartTheme()` | `{ text, grid, context, cat[8], tooltip }` from the tokens, for the current theme |
| `baseOption()` | `{ animation: false, aria, textStyle }`: spread into every `setOption` |
| `tooltipStyle(theme)`, `tooltipHtml(title, [{ name, color, value }], hint?)` | the themed tooltip |
| `axisStyle(theme)` | a category axis' label, line and ticks |
| `renderStatus(app, query, { body, status, empty, error })` | skeleton, dimmed update, empty and error (with Retry) |
| `renderKpis(app, query, [{ id, value, previous, format, goodWhen }], { status, error, fmt })` | fills KPI tiles from the query's first row, with delta pills; `value`/`previous` are row keys |
| `segmented(id, onPick(button))` | presses the clicked button, then calls `onPick` |
| `multiSelect(filter, { mount, label, placeholder, noun, onChange(values) })` | builds a chip multi-select in the empty `.control#mount` and loads the filter's options |
| `onThemeChange(fn)` | call `fn` (re-render) when light/dark changes |
| `logFirstResult(...queries)` | logs columns, first row and executed AQL once per query |
| `message(title, detail?)`, `failure(app, query, title)` | the state elements, for a block of your own |

Dark mode follows the OS. With `<html data-theme-source="host">` it follows the host
(`Anfra.theme`) and `<html data-theme>` instead, light otherwise.
