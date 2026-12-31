"use strict";
const zh = document.documentElement.lang === "zh-CN";
const tr = (en, cn) => (zh ? cn : en);
const target = document.querySelector("#result");
const tabs = document.querySelectorAll("button[data-case]");
const T = globalThis.Timeline;
function element(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
function draw(rows, pair) {
  const before = rows[pair.index - 1],
    after = rows[pair.index],
    max = Math.max(before.input, after.input);
  const num = (x) => x.toLocaleString("en-US");
  target.replaceChildren();
  [before, after].forEach((r, i) => {
    const sample = element("div", "", "sample");
    const title = element("div", "", "between");
    title.append(
      element(
        "span",
        tr("Sample ", "记录 ") +
          (pair.index + i) +
          " · " +
          num(r.input) +
          tr(" input", " 输入"),
      ),
      element(
        "strong",
        (100 * T.cacheRate(r)).toFixed(1) + tr("% cached", "% 缓存"),
      ),
    );
    const ns = "http://www.w3.org/2000/svg";
    const chart = document.createElementNS(ns, "svg");
    chart.setAttribute("viewBox", "0 0 1000 19");
    chart.setAttribute("preserveAspectRatio", "none");
    chart.setAttribute("aria-hidden", "true");
    for (const [x, n, c] of [
      [0, r.cached, "#57d6bc"],
      [r.cached, T.fresh(r), "#ac9fff"],
    ]) {
      const bar = document.createElementNS(ns, "rect");
      bar.setAttribute("width", (n / max) * 1000);
      bar.setAttribute("height", 19);
      bar.setAttribute("x", (x / max) * 1000);
      bar.setAttribute("fill", c);
      chart.append(bar);
    }
    sample.append(
      title,
      chart,
      element(
        "div",
        num(r.cached) +
          tr(" cached", " 缓存") +
          " · " +
          num(T.fresh(r)) +
          tr(" uncached", " 未缓存"),
        "label",
      ),
    );
    target.append(sample);
  });
  const outcome = element("div", "", "outcome");
  for (const [value, caption] of [
    [
      "−" + pair.points.toFixed(1) + tr(" pp", " 个百分点"),
      tr("Cache share", "缓存占比"),
    ],
    ["+" + num(pair.delta), tr("Uncached input", "未缓存输入")],
  ]) {
    const item = element("div", "");
    item.append(element("b", value), element("small", caption));
    outcome.append(item);
  }
  target.append(outcome);
}
T.analyze([exampleLog()]).then(({ rows }) => {
  const pairs = T.changes(rows);
  const show = () => {
    if (location.hash === "#steps" && target.children.length) return;
    const key = location.hash === "#jump" ? "jump" : "drop";
    document.querySelector(".language").hash = key;
    tabs.forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.case === key)),
    );
    draw(rows, pairs[key]);
  };
  tabs.forEach(
    (b) =>
      (b.onclick = () => {
        location.hash = b.dataset.case;
      }),
  );
  window.addEventListener("hashchange", show);
  show();
});
