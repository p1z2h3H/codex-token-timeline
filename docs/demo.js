/* Fictional counts. The demo follows the same parser path as a dropped JSONL file. */
(function (root) {
  "use strict";
  function demo() {
    const inputK = [
      7, 12, 17, 22, 26, 32, 39, 47, 55, 59, 64, 68, 72, 79, 84, 86, 91, 16, 24,
      28, 36, 41, 48, 56,
    ];
    const rates = [
      0, 54, 66, 73, 81, 84, 87, 89, 92, 80, 88, 93, 96, 45, 82, 89, 95, 13, 54,
      81, 79, 85, 89, 92,
    ];
    const output = [
      780, 1240, 548, 952, 1800, 2150, 880, 2450, 1640, 3580, 1160, 2290, 1910,
      3400, 1250, 2420, 860, 1730, 2840, 1190, 970, 2800, 1740, 2290,
    ];
    const data = [];
    let sec = 0;
    const row = (type, payload) =>
      data.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, sec)).toISOString(),
          type,
          payload,
        }),
      );
    const cumulative = {
      input_tokens: 0,
      cached_input_tokens: 0,
      output_tokens: 0,
      reasoning_output_tokens: 0,
      total_tokens: 0,
    };
    for (let i = 0; i < inputK.length; i++) {
      const turn_id = "demo-" + (i + 1);
      row("event_msg", { type: "task_started", turn_id });
      row("turn_context", { turn_id });
      if (i === 17) row("compacted", {});
      const calls = i === 0 ? 1 : 2 + (i % 3);
      for (let j = 0; j < calls; j++) {
        sec += 6 + ((i * 3 + j * 7) % 27);
        const input = Math.round((inputK[i] * 1000) / calls) + j * 37;
        const generated = Math.floor(output[i] / calls) + j * 3;
        const usage = {
          input_tokens: input,
          cached_input_tokens: Math.floor((input * rates[i]) / 100),
          output_tokens: generated,
          reasoning_output_tokens: Math.floor(
            generated * (0.23 + (i % 4) * 0.09),
          ),
          total_tokens: input + generated,
        };
        for (const key of Object.keys(usage)) cumulative[key] += usage[key];
        const message = {
          type: "token_count",
          info: { total_token_usage: cumulative, last_token_usage: usage },
        };
        row("event_msg", message);
        if (j === 1 && i % 4 === 0) row("event_msg", message);
      }
      row("event_msg", { type: "task_complete", turn_id });
      sec += 9 + (i % 8);
    }
    return data.join("\n") + "\n";
  }
  if (typeof module !== "undefined" && module.exports) module.exports = demo;
  else root.exampleLog = demo;
})(globalThis);
