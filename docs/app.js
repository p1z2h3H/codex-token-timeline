"use strict";
const $ = (id) => document.getElementById(id);
const T = globalThis.Timeline;
let zh = new URLSearchParams(location.search).get("lang") === "zh";
const tr = (en, cn) => (zh ? cn : en);
const translations = {
  for: "适用于 Codex",
  guide: "使用说明",
  title: "会话概览",
  export: "导出",
  open: "打开日志",
  timeline: "Token 用量",
  turns: "按轮次",
  samples: "按记录",
  cached: "缓存输入",
  fresh: "未缓存输入",
  output: "输出",
  hide: "隐藏缓存",
  checkpoint: "上下文压缩",
  cachedRatio: "输入缓存占比",
  max: "未缓存输入最多",
  order: "按时间排列",
  generated: "输出最多",
  volume: "总用量最多",
  more: "显示更多",
  privacy: "本地分析 · 不上传日志",
  reset: "载入示例",
  rules: "统计规则 ↗",
  drop: "拖入一份 Codex JSONL 或 JSON 报告",
};
const labels = [...document.querySelectorAll("[data-t]")].map((el) => [
  el,
  el.textContent,
]);
const colors = {
  cached: "#57d6bc",
  fresh: "#a49aff",
  output: "#ffb26c",
  total: "#82b7ff",
};
const num = (n) => n.toLocaleString("en-US");
const pct = (n) => (n === null ? "—" : (100 * n).toFixed(1) + "%");
const pad = (n) => String(n).padStart(2, "0");
const time = (n) =>
  (n >= 3600 ? Math.floor(n / 3600) + ":" : "") +
  pad(Math.floor(n / 60) % 60) +
  ":" +
  pad(n % 60);
function el(tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function svg(tag, attributes = {}, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, value);
  if (text !== "") node.textContent = text;
  return node;
}
function icon(name) {
  const img = svg("svg", { "aria-hidden": "true" });
  img.append(svg("use", { href: "#i-" + name }));
  return img;
}
function modal(title, children) {
  $("dialogTitle").textContent = title;
  $("content").replaceChildren(...children);
  $("dialog").showModal();
  $("dialog").scrollTop = 0;
}
function guide() {
  modal(tr("Open a Codex session", "打开 Codex 会话"), [
    el("h3", tr("1. Find a local rollout", "1. 找到本地日志")),
    el(
      "p",
      tr(
        "Look under your Codex home, then pick a rollout-*.jsonl file from a year/month/day folder. If CODEX_HOME is set, use that directory instead.",
        "在 Codex 主目录的年、月、日子目录中选择 rollout-*.jsonl。若设置了 CODEX_HOME，请使用该目录。",
      ),
    ),
    el(
      "code",
      "macOS / Linux   ~/.codex/sessions/\nWindows   %USERPROFILE%\\.codex\\sessions\\",
    ),
    el("h3", tr("2. Inspect the largest spike", "2. 定位消耗峰值")),
    el(
      "p",
      tr(
        "Open or drop one log. Each bar combines inputs and outputs. Click a bar for details. Switch to samples to see individual usage changes. Hide cached input to isolate fresh work.",
        "拖入一份日志或点击打开日志。每根柱子合并显示输入和输出。点击查看详情，切换到记录查看单次用量变化，也可以隐藏缓存输入。",
      ),
    ),
    el("h3", tr("3. Keep raw logs private", "3. 保护原始日志")),
    el(
      "p",
      tr(
        "Analysis runs inside this tab. Exports omit messages, paths, model names, IDs and wall-clock times. Numbers and elapsed time can still reveal activity patterns. Treat the original log as sensitive.",
        "分析在当前标签页内完成。导出不含消息、路径、模型名、标识符和绝对时间。数值和经过时间仍可能暴露活动规律，请妥善保管原始日志。",
      ),
    ),
    el("h3", tr("What the numbers mean", "计数含义")),
    el(
      "p",
      tr(
        "Cached input is part of input. Reasoning is part of output. Totals show observed traffic. These figures cannot establish billable cost, credits remaining or exact context occupancy.",
        "缓存输入属于输入，推理输出属于输出。这里统计的是日志中的用量，无法据此确定实际费用、剩余额度或当前上下文占用。",
      ),
    ),
  ]);
}
function save(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = el("a");
  a.download = name;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function exportReport() {
  const safe = T.restore(report),
    actions = el("div", "", "buttons");
  const json = el("button", tr("Save JSON", "下载 JSON"), "primary");
  const csv = el("button", tr("Save CSV", "下载 CSV"), "secondary");
  const md = el("button", tr("Save Markdown", "下载 Markdown"), "secondary");
  const copy = el("button", tr("Copy summary", "复制摘要"), "primary");
  const summary = T.markdown(safe, { zh, demo: source === "demo" });
  const details = el("details", "", "excerpt");
  const preview = el("pre", summary);
  const summaryActions = el("div", "", "buttons");
  summaryActions.append(copy, md);
  details.append(
    el("summary", tr("Preview Markdown", "预览 Markdown 摘要")),
    preview,
  );
  md.onclick = () => save(summary, "token-timeline.md", "text/markdown");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      copy.textContent = tr("Copied", "已复制");
    } catch {
      details.open = true;
      const range = document.createRange();
      range.selectNodeContents(preview);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      copy.textContent = tr("Select Copy", "请手动复制");
    }
  };
  json.onclick = () =>
    save(
      JSON.stringify(safe, null, 2) + "\n",
      "token-timeline.json",
      "application/json",
    );
  csv.onclick = () => save(T.csv(safe), "token-timeline.csv", "text/csv");
  actions.append(json, csv);
  modal(tr("Export usage data", "导出用量数据"), [
    el(
      "p",
      tr(
        "Exports omit messages, raw filenames, IDs and absolute timestamps. Review the numbers before sharing.",
        "导出不含消息、原始文件名、标识符和绝对时间。分享前请检查统计数据。",
      ),
    ),
    el("h3", tr("Issue summary", "适合贴进 Issue 的摘要")),
    el(
      "p",
      tr(
        "Markdown includes session totals and up to four samples around the largest changes. It leaves out timings.",
        "Markdown 包含会话总量和最大变化前后的记录，最多列出四条，不含时间信息。",
      ),
    ),
    details,
    summaryActions,
    el("h3", tr("Full data", "完整数据")),
    el(
      "p",
      tr(
        "JSON reopens in this viewer. CSV has one row per sample. Both include relative times and cached input. Turn 0 means unassigned.",
        "JSON 可重新导入，CSV 每条记录一行。两者都包含相对时间和缓存输入，轮次 0 表示无法确定归属。",
      ),
    ),
    actions,
  ]);
}
const diagnostics = () => ({
  invalid: tr("Malformed lines skipped", "跳过的无效行"),
  longLines: tr("Oversized lines skipped", "跳过的超长行"),
  repeats: tr(
    "Duplicate counters or response IDs ignored",
    "已忽略重复快照或响应标识符",
  ),
  resets: tr("Counter resets or inconsistent deltas", "计数重置或增量不一致"),
  carry: tr("Prior session balances excluded", "排除导入前的累计用量"),
  missing: tr("Empty or invalid counters skipped", "跳过的空计数或无效计数"),
  mixed: tr(
    "Streams with different totals, larger observed volume selected",
    "两种来源合计不同，保留观测量较大的一组",
  ),
  partial: tr("Aggregate or partial usage updates", "合并或不完整的用量更新"),
  unknownTurn: tr("Unassigned samples", "无法确定轮次的记录"),
  cacheMissing: tr(
    "Cache count unavailable, counted as zero and excluded from comparisons",
    "缺失缓存计数，合计按零处理，排除相邻对照",
  ),
  compactions: tr("Context compaction markers", "上下文压缩标记"),
});
const sourceNote = () =>
  ({
    snapshots: tr(
      "Uses changes in cumulative token_count values. A repeated snapshot adds zero. Gaps can combine multiple requests into one sample.",
      "根据 token_count 累计值的增量计算。重复快照不会重复相加。日志存在缺口时，一条记录可能合并多次请求。",
    ),
    records: tr(
      "Uses per-response token_usage_record events. Duplicate response IDs are counted once. A second stream of snapshots is never added to this total.",
      "依据逐响应 token_usage_record 计算，同一响应标识符只计一次，不再累加另一组快照。",
    ),
    last: tr(
      "Only last_token_usage was available. Repeated updates cannot be identified reliably. Treat these counts as approximate.",
      "仅有 last_token_usage，无法可靠去重，请把结果视为估计值。",
    ),
  })[report.source];
function notes() {
  const rows = [el("p", sourceNote())];
  for (const [key, label] of Object.entries(diagnostics()))
    if (report.meta[key])
      rows.push(el("h3", label + " · " + num(report.meta[key])));
  rows.push(
    el(
      "p",
      tr(
        "The chart shows activity in file order. Relative time starts at the first observed usage. Missing timestamps keep the previous value. This tool does not estimate fees.",
        "图表按文件顺序展示，时间从首次观测到用量起计算，缺失时间沿用前一个值。本工具不估算费用。",
      ),
    ),
  );
  modal(tr("Counting notes", "统计说明"), rows);
}

let report,
  groups = [],
  order = null,
  filterTurn = undefined,
  byTurn = true,
  focus = 0,
  highest = 0,
  start = 0,
  source = "demo",
  limit = 8,
  generation = 0;
const windowSize = () =>
  $("chart").clientWidth < 410 ? 12 : $("chart").clientWidth < 620 ? 20 : 32;
const label = (g) =>
  byTurn
    ? g.turn
      ? tr("Turn ", "第 ") + g.turn + tr("", " 轮")
      : tr("Unassigned", "未分配")
    : tr("Sample ", "记录 ") + g.index;
function metric(title, value, series, color, exact) {
  const item = el("div", "", "stat" + (value.length > 10 ? " long" : ""));
  const n = el("strong", value);
  n.title = exact;
  item.append(el("span", title), n);
  const mini = svg("svg", {
    viewBox: "0 0 96 35",
    "aria-hidden": "true",
    preserveAspectRatio: "none",
  });
  const high = series.reduce((a, b) => Math.max(a, b), 1);
  const coords = series.map((v, i) => [
    (series.length > 1 ? i / (series.length - 1) : 0.5) * 94 + 1,
    32 - (28 * v) / high,
  ]);
  if (coords.length > 1) {
    mini.append(
      svg("polygon", {
        points: "1,34 " + coords.join(" ") + " 95,34",
        fill: color,
        opacity: ".10",
      }),
    );
    mini.append(
      svg("polyline", {
        points: coords.join(" "),
        stroke: color,
        "stroke-width": 2,
        fill: "none",
      }),
    );
  }
  item.append(mini);
  return item;
}
function drawMetrics() {
  const turns = T.group(report.rows);
  const s = T.sum(turns);
  const real = turns.filter((t) => t.turn);
  const series =
    turns.length > 36
      ? Array.from({ length: 36 }, (_, i) =>
          T.sum(
            turns.slice(
              Math.floor((i * turns.length) / 36),
              Math.floor(((i + 1) * turns.length) / 36),
            ),
          ),
        )
      : turns;
  $("source").textContent =
    source === "demo"
      ? tr("Demo session", "合成示例")
      : source === "report"
        ? tr("Saved report", "导入报告")
        : tr("Local log", "本地日志");
  $("source").classList.toggle("local", source !== "demo");
  const note = el("button", tr("Counting notes", "统计说明"));
  note.onclick = notes;
  note.prepend(icon("help"));
  const elapsed = report.rows.at(-1).second;
  $("meta").replaceChildren(
    el("span", num(real.length) + tr(" turns", " 轮")),
    el("em", "·"),
    el("span", num(report.rows.length) + tr(" samples", " 条记录")),
    el("em", "·"),
    el("span", time(elapsed)),
    el("em", "·"),
    note,
  );
  const specs = [
    [
      tr("Total tokens", "总 Token"),
      num(T.total(s)),
      series.map(T.total),
      colors.total,
      num(T.total(s)),
    ],
    [
      tr("Input cache share", "输入缓存占比"),
      pct(T.cacheRate(s)),
      series.map((t) => (T.cacheRate(t) ?? 0) * 100),
      colors.cached,
      num(s.cached) + " / " + num(s.input),
    ],
    [
      tr("Uncached input", "未缓存输入"),
      num(T.fresh(s)),
      series.map(T.fresh),
      colors.fresh,
      num(T.fresh(s)),
    ],
    [
      tr("Output tokens", "输出 Token"),
      num(s.output),
      series.map((t) => t.output),
      colors.output,
      num(s.output),
    ],
  ];
  $("metrics").replaceChildren(...specs.map((args) => metric(...args)));
  const count = report.meta.compactions;
  $("checkpoint").hidden = !count;
  $("checkpoint").title =
    num(count) + tr(" compaction marker(s)", " 个压缩标记");
  $("details").textContent =
    tr("Counting notes", "统计说明") +
    " · " +
    num(report.meta.repeats) +
    tr(" repeats ignored", " 条重复已排除");
  if (
    source !== "demo" &&
    (report.source === "last" ||
      [
        "partial",
        "resets",
        "unknownTurn",
        "cacheMissing",
        "longLines",
        "invalid",
        "missing",
        "mixed",
        "carry",
      ].some((k) => report.meta[k]))
  ) {
    message(
      tr(
        "Some records require interpretation. See Counting notes for coverage and exclusions.",
        "这份日志有需要留意的记录，请打开统计说明查看覆盖范围与排除项。",
      ),
    );
  }
}
function scale(value) {
  const base = 10 ** Math.floor(Math.log10(Math.max(1, value / 4)));
  return Math.max(1, Math.ceil(value / 4 / base) * base);
}
function tick(n) {
  return n >= 1e6
    ? +(n / 1e6).toFixed(1) + "M"
    : n >= 1000
      ? +(n / 1000).toFixed(1) + "k"
      : String(n);
}
function drawChart() {
  if (!groups.length) return;
  const title = document.querySelector('[data-t="timeline"]');
  title.textContent =
    filterTurn === undefined
      ? tr("Token usage", "Token 用量")
      : filterTurn
        ? tr("Turn ", "第 ") + filterTurn + tr(" samples", " 轮记录")
        : tr("Unassigned", "未分配");
  const chart = $("chart"),
    w = chart.clientWidth,
    h = chart.clientHeight;
  if (w <= 0 || h <= 0) return;
  const plot = svg("svg", { viewBox: "0 0 " + w + " " + h });
  const left = w <= 420 ? 39 : 49,
    right = 5,
    top = 13,
    bottom = h - 27;
  const count = windowSize();
  if (focus < start || focus >= start + count)
    start = Math.floor(focus / count) * count;
  const slice = groups.slice(start, start + count);
  const hide = $("noCache").checked;
  $("cachedLegend").hidden = hide;
  const high = slice.reduce(
    (m, g) => Math.max(m, T.total(g) - (hide ? g.cached : 0)),
    0,
  );
  const step = scale(high);
  const height = (v) => ((bottom - top) * v) / (step * 4);
  for (let i = 0; i <= 4; i++) {
    const y = bottom - height(step * i);
    plot.append(
      svg("line", { x1: left, y1: y, x2: w - right, y2: y, class: "gridline" }),
    );
    plot.append(
      svg(
        "text",
        { x: left - 8, y: y + 4, "text-anchor": "end" },
        tick(step * i),
      ),
    );
  }
  const slot = (w - left - right) / slice.length;
  const width = Math.min(48, slot * 0.66);
  const skip = Math.max(1, Math.ceil((groups.length >= 1000 ? 46 : 25) / slot));
  slice.forEach((g, i) => {
    const id = i + start;
    const x = left + slot * (i + 0.5);
    const bar = svg("g", {
      class: "bar",
      role: "button",
      "aria-pressed": String(id === focus),
      tabindex: id === focus ? "0" : "-1",
      "aria-label":
        label(g) + " · " + num(T.fresh(g)) + tr(" uncached", " 未缓存输入"),
    });
    const note =
      label(g) +
      "\n" +
      tr("Input", "输入") +
      "  " +
      num(g.input) +
      "\n" +
      tr("Cached", "缓存") +
      "  " +
      num(g.cached) +
      "\n" +
      tr("Output", "输出") +
      "  " +
      num(g.output);
    bar.append(svg("title", {}, note));
    bar.append(
      svg("rect", {
        x: x - slot * 0.48,
        y: top - 7,
        width: slot * 0.96,
        height: bottom - top + 13,
        rx: 5,
        class: id === focus ? "hit active" : "hit",
      }),
    );
    let y = bottom;
    for (const [v, fill] of [
      [hide ? 0 : g.cached, colors.cached],
      [T.fresh(g), colors.fresh],
      [g.output, colors.output],
    ]) {
      if (!v) continue;
      const barHeight = height(v);
      y -= barHeight;
      bar.append(
        svg("rect", {
          x: x - width / 2,
          y,
          width,
          height: barHeight,
          fill,
          rx: Math.min(2, barHeight / 2),
        }),
      );
    }
    if (g.compacted)
      bar.append(
        svg("line", {
          class: "marker",
          x1: x - slot * 0.49,
          x2: x - slot * 0.49,
          y1: top - 3,
          y2: bottom,
        }),
      );
    if (id === focus || (i % skip === 0 && Math.abs(id - focus) >= skip))
      bar.append(
        svg(
          "text",
          {
            x,
            y: h - 5,
            "text-anchor": "middle",
            class: id === focus ? "selected" : "",
          },
          g.index || "?",
        ),
      );
    bar.onclick = () => selectItem(id);
    bar.onkeydown = (e) => {
      const key = e.key;
      if (
        !["Enter", " ", "ArrowRight", "ArrowLeft", "Home", "End"].includes(key)
      )
        return;
      e.preventDefault();
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? groups.length - 1
            : id + Number(key === "ArrowRight") - Number(key === "ArrowLeft");
      selectItem(next);
      chart.querySelector('[aria-pressed="true"]')?.focus();
    };
    plot.append(bar);
  });
  chart.replaceChildren(plot);
  $("pager").hidden = groups.length <= count;
  $("back").disabled = start <= 0;
  $("next").disabled = start + count >= groups.length;
  $("range").textContent =
    start + 1 + "–" + (start + slice.length) + " / " + groups.length;
  $("peakLabel").textContent =
    tr("Peak uncached input", "未缓存输入峰值") +
    " · " +
    label(groups[highest]);
  $("turns").setAttribute("aria-pressed", String(byTurn));
  $("samples").setAttribute("aria-pressed", String(!byTurn));
}
function drawDetail() {
  const g = groups[focus],
    fraction = T.cacheRate(g);
  $("focus").textContent = label(g);
  $("elapsed").replaceChildren(
    icon("time"),
    document.createTextNode("+" + time(g.first)),
  );
  const ring = $("ring"),
    base = {
      cx: 80,
      cy: 80,
      r: 66,
      "stroke-width": 13,
      "stroke-linecap": "butt",
      pathLength: 100,
    };
  ring.replaceChildren(
    svg("circle", {
      ...base,
      stroke: fraction === null ? "#343951" : colors.fresh,
    }),
  );
  if (fraction)
    ring.append(
      svg("circle", {
        ...base,
        stroke: colors.cached,
        "stroke-dasharray": 100 * fraction + " 100",
      }),
    );
  $("share").textContent = pct(fraction);
  const lines = [
    [tr("Cached input", "缓存输入"), g.cached, "cached"],
    [tr("Uncached input", "未缓存输入"), T.fresh(g), "fresh"],
    [tr("Output", "输出"), g.output, "output"],
    [tr("Total tokens", "总 Token"), T.total(g), ""],
  ];
  $("breakdown").replaceChildren(
    ...lines.map(([key, value, cls]) => {
      const row = el("div", "", "row");
      row.append(
        el("span", key, cls ? "key " + cls : ""),
        el("strong", num(value)),
      );
      return row;
    }),
  );
  $("drill").textContent = byTurn
    ? tr(
        "Inspect " +
          g.samples +
          " sample" +
          (g.samples === 1 ? "" : "s") +
          " →",
        "查看 " + g.samples + " 条记录 →",
      )
    : tr("← Back to turn", "← 返回轮次") + " · " + (g.turn || "—");
}
function drawTable() {
  const key = $("sort").value;
  $("listTitle").textContent = byTurn
    ? tr("Turn breakdown", "轮次明细")
    : tr("Sample breakdown", "记录明细");
  const headings = [
    byTurn ? tr("Turn", "轮次") : tr("Sample", "记录"),
    tr("Elapsed", "经过时间"),
    byTurn ? tr("Samples", "记录数") : tr("Turn", "轮次"),
    tr("Input", "输入"),
    tr("Cached", "缓存"),
    tr("Cache %", "缓存占比"),
    tr("Uncached", "未缓存"),
    tr("Output", "输出"),
    tr("Of which reasoning", "其中推理"),
  ];
  $("columns").replaceChildren(...headings.map((h) => el("th", h)));
  const pick =
    key === "fresh"
      ? T.fresh
      : key === "total"
        ? T.total
        : key === "output"
          ? (g) => g.output
          : (g) => -g.start;
  if (!order || order.key !== key) {
    const indices = groups.map((_, i) => i);
    if (key !== "time")
      indices.sort((a, b) => pick(groups[b]) - pick(groups[a]));
    order = { key, indices };
  }
  const indices = order.indices;
  $("body").replaceChildren(
    ...indices.slice(0, limit).map((i) => {
      const g = groups[i],
        row = el("tr", "", i === focus ? "chosen" : "");
      const first = el("td");
      first.append(el("button", label(g)));
      row.append(
        first,
        el("td", "+" + time(g.first)),
        el("td", byTurn ? num(g.samples) : g.turn || "—"),
        el("td", num(g.input)),
        el("td", num(g.cached)),
        el("td", pct(T.cacheRate(g)), "mint"),
        el("td", num(T.fresh(g)), "uncached"),
        el("td", num(g.output)),
        el("td", num(g.reasoning)),
      );
      row.onclick = () => {
        selectItem(i);
        $("chart").scrollIntoView({ block: "center" });
      };
      return row;
    }),
  );
  $("more").hidden = limit >= groups.length;
}
function selectItem(i) {
  focus = Math.max(0, Math.min(groups.length - 1, i));
  drawChart();
  drawDetail();
  drawTable();
}
function setMode(turnMode, preferred, only) {
  byTurn = turnMode;
  order = null;
  filterTurn = only;
  groups = T.group(report.rows, byTurn);
  if (only !== undefined) groups = groups.filter((g) => g.turn === only);
  $("checkpoint").hidden = !groups.some((g) => g.compacted);
  limit = 8;
  highest = groups.reduce(
    (peak, g, i) => (T.fresh(g) > T.fresh(groups[peak]) ? i : peak),
    0,
  );
  if (preferred !== undefined) {
    if (turnMode) focus = groups.findIndex((g) => g.turn === preferred);
    else focus = preferred;
  } else focus = highest;
  start =
    !turnMode && preferred !== undefined
      ? Math.max(
          0,
          Math.min(
            preferred - Math.floor(windowSize() / 2),
            groups.length - windowSize(),
          ),
        )
      : 0;
  selectItem(focus < 0 ? 0 : focus);
}
function message(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}
function display(data, kind) {
  report = T.restore(data);
  source = kind;
  $("noCache").checked = false;
  $("sort").value = "fresh";
  message("");
  drawMetrics();
  drawChanges();
  setMode(report.rows.some((r) => r.turn));
}
function drawChanges() {
  const { drop, jump } = T.changes(report.rows);
  const section = $("changes");
  section.replaceChildren();
  section.hidden = !drop && !jump;
  for (const [isDrop, item] of [
    [true, drop],
    [false, jump],
  ]) {
    if (!item) continue;
    const i = item.index,
      before = report.rows[i - 1],
      after = report.rows[i];
    const button = el("button", "", "panel change");
    button.id = isDrop ? "cacheDrop" : "freshJump";
    const format = isDrop ? (r) => pct(T.cacheRate(r)) : (r) => num(T.fresh(r));
    const title = isDrop
      ? tr("Largest cache share drop", "缓存占比最大降幅")
      : tr("Largest uncached input increase", "未缓存输入最大增量");
    const change = isDrop
      ? "−" + item.points.toFixed(1) + tr(" pp", " 个百分点")
      : "+" + num(item.delta);
    const values = el("strong", format(before) + " → " + format(after));
    values.append(el("span", change));
    const note =
      tr("Samples ", "记录 ") +
      num(i) +
      " → " +
      num(i + 1) +
      (item.compacted ? tr(" · Compaction marker", " · 有上下文压缩标记") : "");
    const text = el("span", "", "changeText");
    text.append(el("span", title), values, el("small", note));
    button.append(text, icon("arrow"));
    button.onclick = () => {
      setMode(false, i);
      $("chart").scrollIntoView({ block: "center" });
      $("chart")
        .querySelector('[aria-pressed="true"]')
        ?.focus({ preventScroll: true });
    };
    section.append(button);
  }
}
function setLanguage() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  for (const [node, en] of labels)
    node.textContent = zh ? translations[node.dataset.t] : en;
  $("lang").textContent = tr("中文", "English");
  $("guide").ariaLabel = tr("How to use", "使用说明");
  $("chart").ariaLabel = tr(
    "Token usage. Arrow keys change the selection.",
    "用量图，可用方向键选择。",
  );
  $("close").ariaLabel = tr("Close", "关闭");
  $("sort").ariaLabel = tr("Sort table", "排序");
  if (report) {
    drawMetrics();
    drawChanges();
    selectItem(focus);
  }
}
const errors = () => ({
  noUsage: tr(
    "No supported usage records found. Choose a Codex rollout JSONL.",
    "找不到支持的用量记录。请选择 Codex 的 rollout JSONL。",
  ),
  range: tr("Too many samples or invalid totals.", "用量记录过多或合计无效。"),
  badReport: tr(
    "This file is not a valid exported report.",
    "导入的报告格式不正确。",
  ),
  large: tr(
    "For large logs, use the streaming CLI.",
    "文件较大，请用命令行流式处理。",
  ),
  multiple: tr("Choose one file at a time.", "一次请选择一个文件。"),
});
async function openFile(files) {
  const token = ++generation;
  const file = files[0];
  if (files.length !== 1) {
    message(errors().multiple);
    $("export").disabled = false;
    return;
  }
  try {
    $("export").disabled = true;
    message(tr("Reading locally…", "正在本地分析…"));
    let result, kind;
    if (file.name.toLowerCase().endsWith(".json")) {
      if (file.size > 50000000) throw Error("large");
      result = T.restore(JSON.parse(await file.text()));
      kind = "report";
    } else {
      if (file.size > 512000000) throw Error("large");
      kind = "log";
      async function* chunks() {
        const reader = file.stream().getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            yield value;
          }
        } finally {
          reader.releaseLock();
        }
      }
      result = await T.analyze(chunks(), async (n) => {
        if (token !== generation) throw Error("stop");
        message(
          tr("Reading locally · ", "本地读取中 · ") +
            Math.floor((n / file.size) * 100) +
            "%",
        );
        await new Promise((ok) => setTimeout(ok, 0));
      });
    }
    if (token === generation) display(result, kind);
  } catch (e) {
    if (token === generation)
      message(
        (errors()[e.message] ||
          tr("Unable to parse this file.", "文件解析失败。")) +
          " " +
          tr("Previous view retained.", "保留上一次视图。"),
      );
  } finally {
    if (token === generation) $("export").disabled = false;
  }
}
async function reset() {
  const token = ++generation;
  const r = await T.analyze([exampleLog()]);
  if (token === generation) {
    $("export").disabled = false;
    display(r, "demo");
  }
}
$("lang").onclick = () => {
  zh = !zh;
  setLanguage();
};
$("home").onclick = (e) => {
  e.preventDefault();
  reset();
};
$("reset").onclick = reset;
$("guide").onclick = guide;
$("details").onclick = notes;
$("export").onclick = exportReport;
$("close").onclick = () => $("dialog").close();
$("open").onclick = () => $("file").click();
$("file").onchange = (e) => {
  const list = [...e.target.files];
  e.target.value = "";
  if (list.length) openFile(list);
};
$("peak").onclick = () => selectItem(highest);
$("turns").onclick = () => setMode(true);
$("samples").onclick = () => setMode(false);
$("drill").onclick = () => {
  const g = groups[focus];
  if (byTurn) setMode(false, 0, g.turn);
  else setMode(true, g.turn);
};
$("noCache").onchange = drawChart;
$("back").onclick = () => selectItem(start - windowSize());
$("next").onclick = () => selectItem(start + windowSize());
$("more").onclick = () => {
  limit += 50;
  drawTable();
};
$("sort").onchange = () => {
  limit = 8;
  drawTable();
};
document.ondragover = (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes("Files")) $("drop").hidden = false;
};
document.ondragleave = (e) => {
  if (!e.relatedTarget) $("drop").hidden = true;
};
document.ondrop = (e) => {
  e.preventDefault();
  $("drop").hidden = true;
  openFile([...e.dataTransfer.files]);
};
new ResizeObserver(drawChart).observe($("chart"));
setLanguage();
if (globalThis.reportData) display(globalThis.reportData, "report");
else reset();
