#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const timeline = require("./docs/timeline.js");
const demo = require("./docs/demo.js");
const help = [
  "Codex Token Timeline · local usage inspection for Node 20+",
  "",
  "  node cli.cjs session.jsonl [--json | --csv | --markdown | --html new-report.html]",
  "  node cli.cjs - --json          Read JSONL from stdin",
  "  node cli.cjs --demo            Analyze a synthetic session",
  "  node cli.cjs --example         Print synthetic JSONL for testing",
  "  node cli.cjs - --markdown      Summarize adjacent cache changes without timings",
  "  node cli.cjs --app new.html    Build a standalone offline viewer",
  "",
  "Pass only a file you have permission to inspect. JSON and CSV contain counts,",
  "relative timings and turn numbers. HTML includes the viewer and these metrics.",
].join("\n");

function standalone(report) {
  const read = (name) =>
    fs.readFileSync(path.join(__dirname, "docs", name), "utf8");
  let html = read("index.html").replace(/<link\s+rel="icon"[^>]*>/g, "");
  const policies = [];
  const hash = (src) =>
    "'sha256-" + crypto.createHash("sha256").update(src).digest("base64") + "'";
  const css = read("style.css").replaceAll("\r\n", "\n");
  html = html.replace(
    /<link\s+rel="stylesheet"[^>]*>/g,
    () => "<style>" + css + "</style>",
  );
  const data = report ? timeline.restore(report) : null;
  const script = ["timeline.js", "demo.js", "app.js"]
    .map(read)
    .join("\n;\n")
    .replaceAll("\r\n", "\n")
    .replace(/<\/script/gi, "<\\/script");
  const code =
    "globalThis.reportData=" +
    JSON.stringify(data).replaceAll("<", "\\u003c") +
    ";\n" +
    script;
  policies.push(hash(code));
  html = html
    .replace(/<script[^>]+src="[^"]+"[^>]*><\/script>/g, "")
    .replace("</body>", () => "<script>" + code + "</script></body>")
    .replace("script-src 'self'", "script-src " + policies.join(" "))
    .replace("style-src 'self'", "style-src " + hash(css));
  return html;
}

async function main(argv) {
  if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
    console.log(help);
    return;
  }
  if (argv.length === 1 && argv[0] === "--version") {
    console.log(require("./package.json").version);
    return;
  }
  if (argv.length === 1 && argv[0] === "--example") {
    process.stdout.write(demo());
    return;
  }
  if (argv.length === 2 && argv[0] === "--app") {
    fs.writeFileSync(argv[1], standalone(null), { flag: "wx" });
    return;
  }
  const [source, mode, filename] = argv;
  if (
    !source ||
    (source.startsWith("-") && source !== "-" && source !== "--demo") ||
    (mode && !["--json", "--csv", "--markdown", "--html"].includes(mode)) ||
    argv.length !== (mode === "--html" ? 3 : mode ? 2 : 1)
  )
    throw Error("args");
  const input =
    source === "--demo"
      ? [demo()]
      : source === "-"
        ? process.stdin
        : fs.createReadStream(source);
  const report = await timeline.analyze(input);
  if (mode === "--markdown") {
    process.stdout.write(
      timeline.markdown(report, { demo: source === "--demo" }),
    );
    return;
  }
  if (mode === "--json") {
    console.log(JSON.stringify(report));
    return;
  }
  if (mode === "--csv") {
    process.stdout.write(timeline.csv(report));
    return;
  }
  if (mode === "--html") {
    fs.writeFileSync(filename, standalone(report), { flag: "wx" });
    return;
  }
  const value = timeline.sum(report.rows);
  const turns = timeline.group(report.rows);
  const rate = timeline.cacheRate(value);
  console.log(
    "Codex Token Timeline · " +
      report.source +
      " · " +
      report.rows.length +
      " samples",
  );
  console.log(
    "Input",
    value.input,
    "· cached",
    value.cached,
    "· uncached",
    timeline.fresh(value),
  );
  console.log("Output", value.output, "· reasoning subset", value.reasoning);
  console.log(
    "Input cache share",
    rate === null ? "n/a" : (rate * 100).toFixed(1) + "%",
  );
  console.log("\nTurn\tSamples\tInput\tCached\tFresh\tOutput");
  for (const t of turns)
    console.log(
      [
        t.turn || "?",
        t.samples,
        t.input,
        t.cached,
        timeline.fresh(t),
        t.output,
      ].join("\t"),
    );
  const notes = Object.entries(report.meta)
    .filter(([, v]) => v)
    .map(([k, v]) => k + "=" + v);
  if (notes.length) console.log("\nNotes:", notes.join(" "));
}
module.exports = { standalone };
if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    const known = {
      noUsage: "No supported usage records found.",
      range: "Too many samples or unsafe counters.",
      args: "Check arguments with --help.",
    };
    const errors = {
      ENOENT: "Input or parent directory not found.",
      EEXIST: "Output exists. Choose a new filename.",
      EACCES: "Access denied.",
      EISDIR: "Choose a JSONL file.",
    };
    console.error(
      known[e.message] || errors[e.code] || "Could not process the file.",
    );
    process.exitCode = 2;
  });
