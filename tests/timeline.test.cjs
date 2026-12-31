const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const T = require("../docs/timeline.js");
const demo = require("../docs/demo.js");

function usage(input, cached = 0, output = 0, reasoning = 0) {
  return {
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    reasoning_output_tokens: reasoning,
    total_tokens: input + output,
  };
}
const record = (u, id) => ({
  type: "token_usage_record",
  payload: { usage: u, turn_id: "private-id", response_id: id },
});
const event = (type, data = {}) => ({
  type: "event_msg",
  payload: { type, ...data },
});
const count = (u, last = u) =>
  event("token_count", {
    info: { total_token_usage: u, last_token_usage: last },
  });
const inspect = (...rows) =>
  T.analyze([rows.map((x) => JSON.stringify(x)).join("\r\n")]);
test("the demo uses cumulative deltas and leaves nested counts inside their totals", async () => {
  const r = await T.analyze([demo()]);
  const sum = T.sum(r.rows);
  assert.equal(r.meta.repeats, 5);
  assert.equal(r.meta.compactions, 1);
  assert.equal(r.rows.length, 71);
  assert.equal(T.group(r.rows).length, 24);
  assert.equal(T.group(r.rows)[17].compacted, true);
  assert.equal(T.total(sum), 1155006);
  assert.equal(T.fresh(sum), 203103);
  assert.equal(
    T.group(r.rows).sort((a, b) => T.fresh(b) - T.fresh(a))[0].turn,
    14,
  );
});
test("rate-only notifications and repeated cumulative values are not extra usage", async () => {
  const a = usage(100, 80, 25, 10),
    b = usage(125, 90, 30, 13);
  const r = await inspect(
    count(a),
    event("token_count", { info: null }),
    count(a),
    count(b, usage(25, 10, 5, 3)),
  );
  assert.equal(r.rows.length, 2);
  assert.equal(r.meta.repeats, 1);
  assert.deepEqual(T.sum(r.rows), {
    input: 125,
    cached: 90,
    output: 30,
    reasoning: 13,
  });
  assert.equal(T.cacheRate(T.sum(r.rows)), 0.72);
});
test("a resumed excerpt omits an old balance", async () => {
  const r = await inspect(
    count(usage(5600, 4100, 310), usage(600, 100, 10)),
    count(usage(7000, 4600, 500), usage(1400, 500, 190)),
  );
  assert.equal(r.meta.carry, 1);
  assert.deepEqual(T.sum(r.rows), {
    input: 2000,
    cached: 600,
    output: 200,
    reasoning: 0,
  });
});
test("counter resets use only a reported last event", async () => {
  const r = await inspect(
    count(usage(100, 40)),
    count(usage(70, 20), usage(20)),
    count(usage(50, 10), null),
  );
  assert.equal(T.sum(r.rows).input, 120);
  assert.equal(r.meta.resets, 2);
  assert.equal(r.meta.missing, 1);
});
test("record and snapshot streams never sum together", async () => {
  const a = usage(3, 0, 1);
  const r = await inspect(
    record(a, "id1"),
    record(a, "id1"),
    record(a, "id2"),
    count(usage(6, 0, 2)),
  );
  assert.equal(r.source, "records");
  assert.equal(r.meta.repeats, 1);
  assert.equal(r.rows.length, 2);
  assert.equal(T.total(T.sum(r.rows)), 8);
  assert.equal(T.group(r.rows).length, 1);
});
test("choose the larger observed coverage, recording disagreement", async () => {
  const r = await inspect(record(usage(5), "x"), count(usage(20)));
  assert.equal(r.source, "snapshots");
  assert.equal(r.meta.mixed, 1);
  assert.equal(T.sum(r.rows).input, 20);
});
test("explicit and legacy turns, with one unknown tail observation", async () => {
  const r = await inspect(
    event("task_started", { turn_id: "a" }),
    count(usage(2)),
    { type: "turn_context", payload: { turn_id: "a" } },
    count(usage(4)),
    event("task_complete"),
    event("turn_started", { turn_id: "b" }),
    count(usage(8)),
    event("turn_aborted"),
    count(usage(10)),
  );
  assert.deepEqual(
    r.rows.map((x) => x.turn),
    [1, 1, 2, 0],
  );
  assert.equal(r.meta.unknownTurn, 1);
});
test("older user_message boundaries and missing totals", async () => {
  const r = await inspect(
    event("user_message"),
    count(null, usage(1)),
    event("user_message"),
    count(null, usage(1)),
  );
  assert.deepEqual(
    r.rows.map((x) => x.turn),
    [1, 2],
  );
  assert.equal(r.source, "last");
});
test("handles split multibyte sequences, CRLF and a missing final newline", async () => {
  const data = Buffer.from(
    '\ufeff{"type":"response_item","payload":{"sample":"🙂"}}\r\nbad\r\n' +
      JSON.stringify(count(usage(60))),
  );
  const chunks = Array.from(data, (b) => Buffer.from([b]));
  const r = await T.analyze(chunks);
  assert.equal(r.meta.invalid, 1);
  assert.equal(r.rows[0].input, 60);
});
test("skips oversize payloads, retaining the next complete record", async () => {
  const r = await T.analyze([
    " ".repeat(4 * 1024 * 1024 + 2),
    "bad\n" + JSON.stringify(record(usage(10), "a")),
  ]);
  assert.equal(r.meta.longLines, 1);
  assert.equal(r.rows.length, 1);
});
test("relative seconds are monotone, even if clocks go backwards", async () => {
  const stamp = (minute, u) => ({
    ...count(usage(u)),
    timestamp: "2026-01-01T00:0" + minute + ":00.000Z",
  });
  const r = await inspect(stamp(1, 5), stamp(3, 10), stamp(2, 15));
  assert.deepEqual(
    r.rows.map((x) => x.second),
    [0, 120, 120],
  );
  assert.ok(!JSON.stringify(r).includes("2026-"));
});
test("reject malformed or absent counters without false zero summaries", async () => {
  for (const bad of [
    usage(-1),
    usage(1, 2),
    usage(0),
    usage(1, 1, 1, 2),
    usage("5"),
    usage(2 ** 54),
  ]) {
    await assert.rejects(inspect(count(bad)), /noUsage/);
  }
  await assert.rejects(
    inspect(event("token_count", { info: null })),
    /noUsage/,
  );
  const r = await inspect(count(usage(0, 0, 50)));
  assert.equal(T.cacheRate(r.rows[0]), null);
});
test("exports drop messages, identifiers, paths and unknown properties", async () => {
  const secret = "do-not-export";
  const r = await inspect(
    { type: "session_meta", payload: { id: secret, cwd: secret } },
    event("user_message", { message: secret }),
    record(usage(148, 20, 8), secret),
  );
  r.extra = secret;
  r.meta.bad = secret;
  r.rows[0].text = secret;
  for (const out of [JSON.stringify(T.restore(r)), T.csv(r)]) {
    assert.equal(out.includes(secret), false);
    assert.equal(out.includes("private-id"), false);
  }
  assert.ok(T.csv(r).endsWith("1,1,0,148,20,128,8,0,0\n"));
  r.rows[0].second = "=cmd";
  assert.throws(() => T.restore(r), /badReport/);
});
test("CLI accepts a pipe and refuses accidental overwrite", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timeline-test-"));
  const report = path.join(dir, "report.html");
  const cli = path.join(__dirname, "../cli.cjs");
  const pipe = spawnSync(process.execPath, [cli, "-", "--json"], {
    input: demo(),
    encoding: "utf8",
  });
  assert.equal(JSON.parse(pipe.stdout).rows.length, 71);
  fs.writeFileSync(report, "keep");
  t.after(() => {
    fs.unlinkSync(report);
    fs.rmdirSync(dir);
  });
  const result = spawnSync(process.execPath, [cli, "--demo", "--html", report]);
  assert.equal(result.status, 2);
  assert.equal(fs.readFileSync(report, "utf8"), "keep");
});
test("standalone export contains no raw log values", async () => {
  const { standalone } = require("../cli.cjs");
  const token = "sensitive-original-data";
  const r = await inspect(
    event("user_message", { message: token }),
    record(usage(220), token),
  );
  const html = standalone(r);
  assert.ok(!html.includes(token));
  assert.ok(!html.includes("private-id"));
  assert.ok(!html.includes("<script src="));
  assert.ok(html.includes("sha256-"));
});
