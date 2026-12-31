# Codex Token Timeline

**Which turn sent the most uncached input?** Drop a Codex session log into a local timeline and inspect spikes, cache reuse and output, one turn at a time.

[Try a synthetic session](https://p1z2h3h.github.io/codex-token-timeline/) · [Download one offline HTML file](https://github.com/p1z2h3H/codex-token-timeline/releases/latest/download/token-timeline.html) · [简体中文](README.zh-CN.md) · [Tests](https://github.com/p1z2h3H/codex-token-timeline/actions/workflows/test.yml)

<a href="https://p1z2h3h.github.io/codex-token-timeline/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/preview.png">
    <img src="assets/demo.gif" alt="A synthetic Codex session with a large uncached input spike on turn 14 and a compaction before turn 18" width="100%">
  </picture>
</a>

In the example, **turn 17** has the most total traffic, but **turn 14** has the most uncached input. Select **Hide cached** to see why. Click a bar and inspect the samples behind it. The orange dashed line shows the next observed usage after a compaction marker.

## Where did cache reuse change?

[Compare two cache drops interactively](https://p1z2h3h.github.io/codex-token-timeline/cache-drops/). See how input size changes the picture without opening a private log.

The largest percentage drop can be different from the largest increase in tokens. Try both comparisons below the chart. Each one jumps to the later observation. Press **←** to inspect the previous sample.

| In the synthetic example | Before | After | Change |
| --- | ---: | ---: | ---: |
| Cache share, samples 49 → 50 | 95.0% | 13.0% | −82.0 percentage points |
| Uncached input, samples 37 → 38 | 1,442 | 14,484 | +13,042 tokens |

The comparison uses adjacent observations in file order, across turn boundaries. It skips pairs with zero input or missing cache counters. Cache drops smaller than 0.05 percentage points round away. A compaction marker indicates timing only. The log cannot say why cache reuse changed.

Choose **Export → Preview Markdown** to inspect a short summary suitable for an issue. It includes totals and at most four observations, without timing or conversation text. Copy or download the summary locally. Nothing is posted for you.

## Use your own session

1. Open the [local-first viewer](https://p1z2h3h.github.io/codex-token-timeline/) or download `token-timeline.html` from [Releases](https://github.com/p1z2h3H/codex-token-timeline/releases/latest). The downloaded page works offline.
2. Pick one `rollout-*.jsonl` from the year / month / day directories under `~/.codex/sessions/` on Linux or macOS, or `%USERPROFILE%\.codex\sessions\` on Windows. If configured, start from `CODEX_HOME`.
3. Use **Turns** for the overview, **Samples** for individual observations, and **Counting notes** to check for missing data. Arrow keys move between bars.
4. Export JSON to reopen a report later or CSV for a spreadsheet.

**Keep raw logs private.** The static viewer reads only the file you choose. No API, account or analytics. Reports omit conversation text, tool arguments, model names, paths, IDs, filenames and wall-clock timestamps. Relative timing and volumes can still reveal activity patterns. Review exports before sharing.

## CLI

Node.js 20+ with no runtime dependencies. The viewer and CLI share the same parser. With npm and Git available, run the demo directly from the GitHub release tag.

```sh
npm exec --ignore-scripts --package=git+https://github.com/p1z2h3H/codex-token-timeline.git#v0.2.0 -- codex-token-timeline --demo
```

Or clone the repository to keep a local copy.

```sh
git clone https://github.com/p1z2h3H/codex-token-timeline.git
cd codex-token-timeline
node cli.cjs --demo
node cli.cjs --demo --html demo.html

# Substitute the path to a local rollout
node cli.cjs session.jsonl
node cli.cjs session.jsonl --html report.html
node cli.cjs session.jsonl --json > report.json
node cli.cjs session.jsonl --csv > report.csv
node cli.cjs session.jsonl --markdown > summary.md
```

Use `-` in place of the input path to read JSONL from stdin. `--example` prints synthetic JSONL. `--app viewer.html` builds the standalone viewer. The HTML options require a new output filename. Shell redirection can overwrite files, so always redirect to a separate, new path.

## Counting rules

| Signal | Treatment |
| --- | --- |
| Input | Includes cached input. Uncached input = input − cached input. |
| Output | Includes reasoning output. Reasoning is shown as a subset. |
| Total | Input + output, summed over observed samples. Cache share is summed cached input divided by summed input. |
| `event_msg.token_count` | Difference successive cumulative counters. Ignore repeated totals and rate-limit-only updates. At a reset use a valid last observation, otherwise skip. If the first snapshot carries earlier usage, keep its last observation where available. |
| `token_usage_record` | Deduplicate per-response records by response ID when present. When both streams exist, take the one with the larger observed input + output, preferring response records on ties. Never add both. Disagreement appears in Counting notes. |
| Incomplete logs | Last-only events are a fallback when neither primary stream has data. They can repeat. A sample can aggregate several requests. Missing cache counts use a matching last event if available, then default to zero in totals. Missing reasoning counts default to zero. |
| Turns | Use explicit boundaries, turn context or response turn IDs. Older logs can fall back to user-message boundaries. Unassigned samples keep turn 0. Turn numbers are local to the observed data. |

This is an **independent diagnostic tool**. Observed tokens cannot establish a bill, remaining credits or exact context occupancy. App versions and providers can change log formats. Once a file reaches 200,000 observations per stream the parser refuses additional samples. The browser accepts JSONL up to 512 MB and exported JSON up to 50 MB. Lines over 4 Mi UTF-16 units are skipped with a note.

Implementation references: Codex's [usage types](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/protocol/src/protocol.rs#L2662-L2770) and [rollout envelope](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/history/src/rollout_payload.rs). All examples in this repository are synthetic.

## Contributing

Run `node --test tests/timeline.test.cjs`. Browser tests require Python Playwright and Chromium, then `python tests/browser.py`. For parsing problems, include **only a minimal synthetic example** with fabricated counts and IDs. Never attach a real rollout.

[MIT](LICENSE) · If you want to set a budget **before** sending source files, try [PromptParcel](https://github.com/p1z2h3H/promptparcel).
