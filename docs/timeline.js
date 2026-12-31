/* A shared, streaming parser for Codex JSONL. Only numbers and known enums survive. */
(function (root) {
  "use strict";
  const fields = ["input", "cached", "output", "reasoning"];
  const counters = [
    "invalid",
    "longLines",
    "repeats",
    "resets",
    "carry",
    "missing",
    "mixed",
    "partial",
    "unknownTurn",
    "compactions",
  ];
  const format = "codex-token-timeline/v1";
  const MAX_ITEMS = 200000;
  const LINE_LIMIT = 4 * 1024 * 1024;
  const zero = () => ({ input: 0, cached: 0, output: 0, reasoning: 0 });
  const natural = (n) => Number.isSafeInteger(n) && n >= 0;
  const valid = (obj) =>
    obj &&
    fields.every((k) => natural(obj[k])) &&
    obj.cached <= obj.input &&
    obj.reasoning <= obj.output &&
    Number.isSafeInteger(obj.input + obj.output);
  const usage = (raw) => {
    if (!raw) return null;
    const u = {
      input: raw.input_tokens,
      cached: raw.cached_input_tokens ?? 0,
      output: raw.output_tokens,
      reasoning: raw.reasoning_output_tokens ?? 0,
    };
    return valid(u) ? u : null;
  };
  const total = (obj) => obj.input + obj.output;
  const fresh = (obj) => obj.input - obj.cached;
  const cacheRate = (obj) => (obj.input ? obj.cached / obj.input : null);
  const minus = (a, b) =>
    Object.fromEntries(fields.map((k) => [k, a[k] - b[k]]));
  function sum(rows) {
    const value = zero();
    for (const row of rows) for (const key of fields) value[key] += row[key];
    if (!valid(value)) throw Error("range");
    return value;
  }
  const readTime = (s) => {
    if (typeof s !== "string" || s.length > 50) return null;
    const stamp = Date.parse(s);
    return Number.isFinite(stamp) ? stamp : null;
  };

  function collector() {
    const meta = Object.fromEntries(counters.map((k) => [k, 0]));
    const turns = new Map(),
      responses = new Set(),
      snapshots = [],
      records = [],
      lastOnly = [];
    let current = 0,
      nextTurn = 1,
      seenBoundary = false,
      previous = null,
      firstTime = null,
      lastTime = 0;
    let pendingContext = false;
    function turnId(key) {
      if (typeof key !== "string" || !key || key.length > 256) return 0;
      if (!turns.has(key)) {
        if (turns.size >= MAX_ITEMS) throw Error("range");
        turns.set(key, nextTurn++);
      }
      return turns.get(key);
    }
    function add(to, u, turn, timestamp) {
      if (!u || !total(u)) return;
      if (to.length >= MAX_ITEMS) throw Error("range");
      if (timestamp !== null) {
        firstTime ??= timestamp;
        lastTime = Math.max(
          lastTime,
          Math.round((timestamp - firstTime) / 1000),
        );
      }
      to.push({ ...u, turn, second: lastTime, checkpoint: meta.compactions });
    }
    function accept(row) {
      if (!row || typeof row !== "object" || typeof row.type !== "string") {
        meta.invalid++;
        return;
      }
      const p = row.payload;
      if (row.type === "compacted") {
        meta.compactions++;
        return;
      }
      if (!p || typeof p !== "object") return;
      if (row.type === "turn_context") {
        const id = turnId(p.turn_id);
        if (id) {
          current = id;
          pendingContext = true;
        }
        return;
      }
      if (row.type === "token_usage_record") {
        const u = usage(p.usage);
        if (!u || !total(u)) {
          meta.missing++;
          return;
        }
        if (
          typeof p.response_id === "string" &&
          p.response_id.length > 0 &&
          p.response_id.length <= 256
        ) {
          if (responses.has(p.response_id)) {
            meta.repeats++;
            return;
          }
          responses.add(p.response_id);
        }
        add(records, u, turnId(p.turn_id) || current, readTime(row.timestamp));
        return;
      }
      if (row.type !== "event_msg") return;
      if (p.type === "turn_started" || p.type === "task_started") {
        current = turnId(p.turn_id) || nextTurn++;
        seenBoundary = true;
        pendingContext = false;
        return;
      }
      if (
        p.type === "turn_complete" ||
        p.type === "task_complete" ||
        p.type === "turn_aborted"
      ) {
        current = 0;
        pendingContext = false;
        return;
      }
      if (p.type === "user_message" && !seenBoundary) {
        if (!pendingContext) current = nextTurn++;
        pendingContext = false;
        return;
      }
      if (p.type !== "token_count" || !p.info) return;
      const when = readTime(row.timestamp);
      const last = usage(p.info.last_token_usage);
      const cumulative = usage(p.info.total_token_usage);
      if (!cumulative || !total(cumulative)) {
        if (last && total(last)) add(lastOnly, last, current, when);
        else meta.missing++;
        return;
      }
      let u;
      if (!previous) {
        // A log may start in the middle of a thread with a large carried balance.
        if (
          last &&
          total(last) &&
          valid(minus(cumulative, last)) &&
          total(last) < total(cumulative)
        ) {
          u = last;
          meta.carry++;
        } else {
          u = cumulative;
          if (!last || total(last) !== total(cumulative)) meta.partial++;
        }
      } else {
        u = minus(cumulative, previous);
        if (fields.every((k) => u[k] === 0)) {
          meta.repeats++;
          return;
        }
        if (!valid(u)) {
          meta.resets++;
          // A decreasing counter can be a reset, rollback or truncated record.
          // Only retain one explicit usage event, never a whole uncertain balance.
          u = last;
          if (!u || !total(u)) meta.missing++;
        } else if (!last || fields.some((k) => u[k] !== last[k]))
          meta.partial++;
      }
      previous = cumulative;
      add(snapshots, u, current, when);
    }
    function finish() {
      // Current builds may emit both streams. Keep exactly one for a given file.
      let rows = snapshots,
        source = "snapshots";
      if (records.length) {
        const a = sum(records),
          b = sum(snapshots);
        if (snapshots.length && fields.some((k) => a[k] !== b[k])) meta.mixed++;
        if (!snapshots.length || total(a) >= total(b)) {
          rows = records;
          source = "records";
        }
      }
      if (!rows.length && lastOnly.length) {
        rows = lastOnly;
        source = "last";
      }
      if (!rows.length) throw Error("noUsage");
      if (source !== "last" && lastOnly.length) meta.partial += lastOnly.length;
      const ids = new Map();
      for (const row of rows) {
        if (!row.turn) {
          meta.unknownTurn++;
          continue;
        }
        if (!ids.has(row.turn)) ids.set(row.turn, ids.size + 1);
        row.turn = ids.get(row.turn);
      }
      sum(rows);
      return { format, source, meta, rows };
    }
    return { accept, meta, finish };
  }

  async function analyze(chunks, progress) {
    const c = collector(),
      decoder = new TextDecoder();
    let next = "",
      long = false,
      processed = 0,
      deadline = Date.now() + 50;
    function parse(line) {
      if (!line.trim()) return;
      let value;
      try {
        value = JSON.parse(line);
      } catch {
        c.meta.invalid++;
        return;
      }
      c.accept(value);
    }
    function push(text) {
      let start = 0;
      for (;;) {
        const end = text.indexOf("\n", start);
        const tail = end < 0;
        const slice = text.slice(start, tail ? undefined : end);
        if (!long && next.length + slice.length > LINE_LIMIT) {
          long = true;
          next = "";
          c.meta.longLines++;
        }
        if (!long) next += slice;
        if (tail) break;
        if (!long) parse(next);
        long = false;
        next = "";
        start = end + 1;
      }
    }
    for await (const chunk of chunks) {
      processed += chunk.byteLength ?? chunk.length;
      push(
        typeof chunk === "string"
          ? chunk
          : decoder.decode(chunk, { stream: true }),
      );
      if (progress && Date.now() > deadline) {
        await progress(processed);
        deadline = Date.now() + 50;
      }
    }
    push(decoder.decode());
    if (!long) parse(next);
    return c.finish();
  }
  // Rebuild from a numeric allowlist when reopening an exported JSON report.
  function restore(value) {
    if (
      value?.format !== format ||
      !Array.isArray(value.rows) ||
      !value.rows.length ||
      value.rows.length > MAX_ITEMS ||
      !["records", "snapshots", "last"].includes(value.source)
    )
      throw Error("badReport");
    const meta = Object.fromEntries(
      counters.map((k) => [k, natural(value.meta?.[k]) ? value.meta[k] : 0]),
    );
    const rows = value.rows.map((r) => {
      if (
        !valid(r) ||
        !natural(r.turn) ||
        !natural(r.second) ||
        !natural(r.checkpoint)
      )
        throw Error("badReport");
      const { input, cached, output, reasoning, turn, second, checkpoint } = r;
      return { input, cached, output, reasoning, turn, second, checkpoint };
    });
    sum(rows);
    return { format, source: value.source, meta, rows };
  }
  function group(rows, byTurn = true) {
    const groups = new Map();
    let previous = 0;
    rows.forEach((row, i) => {
      const key = byTurn ? row.turn : i + 1;
      if (!groups.has(key))
        groups.set(key, {
          ...zero(),
          first: row.second,
          last: row.second,
          turn: row.turn,
          index: key,
          samples: 0,
          compacted: false,
          start: i,
        });
      const entry = groups.get(key);
      for (const k of fields) entry[k] += row[k];
      entry.last = row.second;
      entry.samples++;
      if (row.checkpoint > previous) entry.compacted = true;
      previous = row.checkpoint;
    });
    return [...groups.values()];
  }
  function csv(report) {
    const { rows } = restore(report);
    return (
      [
        "sample,turn,elapsed_seconds,input,cached_input,uncached_input,output,reasoning_output,compactions_so_far",
        ...rows.map((r, i) =>
          [
            i + 1,
            r.turn,
            r.second,
            r.input,
            r.cached,
            fresh(r),
            r.output,
            r.reasoning,
            r.checkpoint,
          ].join(","),
        ),
      ].join("\n") + "\n"
    );
  }
  const api = {
    format,
    analyze,
    restore,
    group,
    sum,
    total,
    fresh,
    cacheRate,
    csv,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Timeline = api;
})(globalThis);
