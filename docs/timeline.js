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
    "cacheMissing",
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
    if (raw.cached_input_tokens == null) u.cacheMissing = 1;
    return valid(u) ? u : null;
  };
  const total = (obj) => obj.input + obj.output;
  const fresh = (obj) => obj.input - obj.cached;
  const cacheRate = (obj) => (obj.input ? obj.cached / obj.input : null);
  function minus(a, b) {
    const difference = Object.fromEntries(fields.map((k) => [k, a[k] - b[k]]));
    if (a.cacheMissing || b.cacheMissing) {
      // An absent cumulative cache counter cannot be treated as a real zero
      // when it disappears or reappears between snapshots.
      difference.cached = 0;
      difference.cacheMissing = 1;
    }
    return difference;
  }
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
          if (
            u.cacheMissing &&
            last &&
            !last.cacheMissing &&
            last.input === u.input &&
            last.output === u.output
          ) {
            u = { ...u, cached: last.cached };
            delete u.cacheMissing;
          }
          if (!last || total(last) !== total(cumulative)) meta.partial++;
        }
      } else {
        u = minus(cumulative, previous);
        if (
          u.cacheMissing &&
          last &&
          !last.cacheMissing &&
          last.input === u.input &&
          last.output === u.output
        ) {
          u.cached = last.cached;
          delete u.cacheMissing;
        }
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
        if (row.cacheMissing) meta.cacheMissing++;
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
      const clean = {
        input,
        cached,
        output,
        reasoning,
        turn,
        second,
        checkpoint,
      };
      if (r.cacheMissing === 1) clean.cacheMissing = 1;
      return clean;
    });
    meta.cacheMissing = rows.filter((r) => r.cacheMissing).length;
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
  // Compare adjacent, measured samples in file order. Dropping a zero-input
  // row first would invent an adjacency that never occurred in the log.
  function changes(rows) {
    let drop = null,
      jump = null;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      if (!a.input || !b.input || a.cacheMissing || b.cacheMissing) continue;
      const points = (cacheRate(a) - cacheRate(b)) * 100;
      const delta = fresh(b) - fresh(a);
      const change = {
        index: i,
        points,
        delta,
        compacted: b.checkpoint > a.checkpoint,
      };
      if (points >= 0.05 && (!drop || points > drop.points)) drop = change;
      if (delta > 0 && (!jump || delta > jump.delta)) jump = change;
    }
    return { drop, jump };
  }
  // Only allowlisted numbers and fixed phrases enter the shareable excerpt.
  // In particular, never interpolate a filename, an ID or a timestamp.
  function markdown(report, { zh = false, demo = false } = {}) {
    const { rows, meta, source } = restore(report);
    const { drop, jump } = changes(rows);
    const tr = (en, cn) => (zh ? cn : en);
    const s = sum(rows);
    const fmt = (row) =>
      !row.input || row.cacheMissing
        ? "—"
        : (100 * cacheRate(row)).toFixed(1) + "%";
    const lines = [
      "## Codex Token Timeline" +
        (demo ? tr(" · Synthetic example", " · 合成示例") : ""),
      "",
      tr("Observed samples", "用量记录") +
        " · " +
        rows.length +
        " (" +
        source +
        ")",
      "",
      tr(
        "| Input | Cached input | Uncached input | Output | Total |",
        "| 输入 | 缓存输入 | 未缓存输入 | 输出 | 合计 |",
      ),
      "| ---: | ---: | ---: | ---: | ---: |",
      "| " +
        [s.input, s.cached, fresh(s), s.output, total(s)].join(" | ") +
        " |",
      "",
    ];
    const samples = new Set();
    for (const [isDrop, item] of [
      [true, drop],
      [false, jump],
    ]) {
      if (!item) continue;
      const i = item.index;
      samples.add(i - 1);
      samples.add(i);
      const name = isDrop
        ? tr("Largest cache share drop", "缓存占比最大降幅") +
          " · " +
          item.points.toFixed(1) +
          tr(" percentage points", " 个百分点")
        : tr("Largest uncached input increase", "未缓存输入最大增量") +
          " · +" +
          item.delta;
      lines.push(
        "- " +
          name +
          tr(" · samples ", " · 记录 ") +
          i +
          " → " +
          (i + 1) +
          (item.compacted
            ? tr(
                " (compaction marker between samples)",
                "（两条记录间有压缩标记）",
              )
            : ""),
      );
    }
    if (samples.size) {
      lines.push(
        "",
        tr(
          "| Sample | Turn | Input | Cached | Cache share | Uncached | Output |",
          "| 记录 | 轮次 | 输入 | 缓存输入 | 缓存占比 | 未缓存输入 | 输出 |",
        ),
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
      );
      for (const i of [...samples].sort((a, b) => a - b)) {
        const r = rows[i];
        lines.push(
          "| " +
            [
              i + 1,
              r.turn || "—",
              r.input,
              r.cached,
              fmt(r),
              fresh(r),
              r.output,
            ].join(" | ") +
            " |",
        );
      }
    } else {
      lines.push(
        tr(
          "No qualifying change between adjacent samples.",
          "没有符合条件的相邻用量变化。",
        ),
      );
    }
    const notes = Object.entries(meta)
      .filter(([, n]) => n)
      .map(([k, n]) => k + "=" + n);
    if (notes.length)
      lines.push(
        "",
        tr("Counting notes", "统计说明") + " · " + notes.join(", "),
      );
    if (meta.cacheMissing)
      lines.push(
        "",
        tr(
          "Missing cache counts default to zero in totals and are excluded from comparisons.",
          "合计时缺失的缓存计数按零处理，相邻对照排除这些记录。",
        ),
      );
    if (source === "last")
      lines.push(
        "",
        tr(
          "Last-only samples can repeat.",
          "只提供最近一次用量的记录可能重复。",
        ),
      );
    lines.push(
      "",
      tr(
        "Changes compare consecutive observations. The log cannot establish a cause or a bill.",
        "变化只对比相邻观测值。日志无法确定变化原因或实际费用。",
      ),
      "",
      "[Codex Token Timeline](https://github.com/p1z2h3H/codex-token-timeline)",
      "",
    );
    return lines.join("\n");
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
    changes,
    markdown,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Timeline = api;
})(globalThis);
