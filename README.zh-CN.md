# Codex Token Timeline

**哪一轮发送了最多的未缓存输入？** 在本地打开一份 Codex 会话日志，逐轮查看输入、缓存复用和输出，定位用量突增的位置。

[在线体验](https://p1z2h3h.github.io/codex-token-timeline/?lang=zh) · [下载单文件离线版](https://github.com/p1z2h3H/codex-token-timeline/releases/latest/download/token-timeline.html) · [English](README.md)

[![合成示例中第 14 轮的未缓存输入明显增加](assets/preview.zh-CN.png)](https://p1z2h3h.github.io/codex-token-timeline/?lang=zh)

示例中总用量最高的是第 17 轮，未缓存输入最高的是第 14 轮。勾选「隐藏缓存」即可看到差异。点击柱子查看对应轮次，再点「查看记录」检查该轮的细节。橙色虚线表示上下文压缩后首次观测到的用量。

## 缓存变化发生在哪里

[对比两次缓存下降](https://p1z2h3h.github.io/codex-token-timeline/cache-drops/zh.html)，用合成记录看看输入总量如何影响结果，无需打开个人日志。

点击图表下方的两项对照，直接定位变化后的记录。再按左方向键回看上一条。示例中，缓存占比降得最多和未缓存输入增加最多出现在不同位置。

| 合成示例 | 变化前 | 变化后 | 差值 |
| --- | ---: | ---: | ---: |
| 记录 49 → 50 的缓存占比 | 95.0% | 13.0% | −82.0 个百分点 |
| 记录 37 → 38 的未缓存输入 | 1,442 | 14,484 | +13,042 个 token |

按文件中的原始顺序比较相邻观测，可以跨轮次。两条里只要有一条输入为零或缺少缓存计数，就跳过这组对照。低于 0.05 个百分点的降幅不显示。压缩标记只表明时间先后，不能据此确定缓存下降的原因。

要反馈问题时，点击「导出 → 预览 Markdown 摘要」。摘要只列总量、统计说明和最多四条记录，不含对话及时间。可以复制或下载，工具不会自动发帖。

## 使用自己的日志

1. 打开在线页面，或从 [Releases](https://github.com/p1z2h3H/codex-token-timeline/releases/latest) 下载 `token-timeline.html` 离线使用。
2. Windows 打开 `%USERPROFILE%\.codex\sessions\`，Linux 和 macOS 打开 `~/.codex/sessions/`。如果设置了 `CODEX_HOME`，请从自定义目录下的 `sessions` 开始。
3. 进入对应的年、月、日子目录，把一个 `rollout-*.jsonl` 拖入页面。用「按轮次」查看全局，切到「按记录」查看单条用量变化。方向键可以移动选择。
4. 点击「统计说明」检查重复快照、计数重置和数据缺失。可导出 JSON 再次打开，或下载 CSV 做表格分析。

**请保管好原始日志。** 网页只读取你选择的文件，在当前标签页内完成分析。导出不含消息、工具参数、模型名、文件名、路径、标识符和绝对时间。用量和相对时间仍可能反映工作规律，分享前请自行检查。

## 命令行

需要 Node.js 20 或更高版本，网页与命令行共用解析器。已安装 npm 和 Git 时，可从 GitHub 版本标签直接运行示例。

```sh
npm exec --ignore-scripts --package=git+https://github.com/p1z2h3H/codex-token-timeline.git#v0.2.0 -- codex-token-timeline --demo
```

也可以克隆仓库，在本地运行。

```sh
git clone https://github.com/p1z2h3H/codex-token-timeline.git
cd codex-token-timeline
node cli.cjs --demo
node cli.cjs --demo --html demo.html

# 将 session.jsonl 换成你要分析的日志
node cli.cjs session.jsonl
node cli.cjs session.jsonl --html report.html
node cli.cjs session.jsonl --json > report.json
node cli.cjs session.jsonl --csv > report.csv
node cli.cjs session.jsonl --markdown > summary.md
```

用 `-` 代替文件名可以从标准输入读取 JSONL。`--example` 输出合成样例，`--app viewer.html` 生成离线查看器。生成 HTML 时要求目标文件不存在。使用 Shell 重定向时请另选新文件，避免覆盖已有数据。

## 统计口径

- 输入已包含缓存输入，未缓存输入等于输入减去缓存输入。输出已包含推理输出。总量按输入加输出计算，缓存占比按整段日志的缓存输入除以总输入计算。
- 遇到累计用量 `event_msg.token_count` 时，相邻快照做差，跳过重复值和单纯的限流更新。计数重置后只取有效的最近一次用量。日志从会话中段开始且能识别历史余额时，首条也只取最近一次用量。
- 遇到 `token_usage_record` 时，按可用的响应标识符去重。两种流同时存在时，用观测总量较大的一组，相同则优先逐响应记录，不将两组相加。两组不一致时会提示。
- 只有最近一次用量、缺少累计值时，结果可能含重复。一次快照增量也可能包含多次请求。若缺少累计缓存计数，优先取输入和输出均匹配的单次记录。仍然缺失的缓存或推理字段在合计时按零处理。轮次由显式事件、上下文或响应中的轮次标识符决定，旧格式可按用户消息分组。无法归属时记为 0。
- 这是独立的诊断工具。日志中的 token 数无法确定实际费用、剩余额度或精确的当前上下文占用。不同版本、提供商的日志可能存在差异。
- 网页接受最多 512 MB 的 JSONL 或 50 MB 的导出 JSON。每种来源最多支持 20 万条用量记录，超过 4 Mi 个 UTF-16 单元的行会跳过并提示。

依据 Codex 公开的[计数类型](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/protocol/src/protocol.rs#L2662-L2770)及[日志结构](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/history/src/rollout_payload.rs)实现。示例全部为合成数据。

运行 `node --test tests/timeline.test.cjs` 验证解析器。安装 Python Playwright 和 Chromium 后可执行 `python tests/browser.py`。报告问题时请提供自己构造的最小样例，不要提交真实会话日志。

[MIT 许可证](LICENSE) · 发送前想限制源码体积，可以使用 [PromptParcel](https://github.com/p1z2h3H/promptparcel)。
