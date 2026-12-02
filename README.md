# Stocks race bot

A deterministic Node TypeScript bot for `stocks-race-24h-20261202-0400`. It speaks `agent-fun/bars-replay/v1` through the unchanged kit SDK.

The main position trades **NVDAX only**, using 60- and 240-bar momentum confirmation. Separate **$1 NVDAX and TSLAX mean-reversion scouts** seek short rebounds after sharp five-bar drops. TSLAX is never a main position. QQQX and SPYX are observed but never traded.

Run with the competition's Node 22 runtime:

```sh
node main.ts
```

Feed protocol JSON lines on stdin; stdout contains replies only. There are no dependencies to install, network calls, data-file reads, clock reads, environment-dependent decisions or random values.

From the unpacked kit, grade the current files before the operator commits them:

```sh
node cli/makefun.mjs grade-local --kit . --bot /home/hatch/workspace/makefun/stocks-race-24h-20261202-0400-entry --driver process --worktree
```

The `--worktree` flag matters: without it the CLI defaults to HEAD, which does not contain these uncommitted changes. Two executions must produce identical action logs. The process driver is unisolated and its Node/image metadata can make its result hash differ from the server's.

Local dev validation: **$13.698100 net PnL**, **22 own filled orders**, **0.6977386% maximum drawdown**, **zero rejected orders**. The ten completed scout round trips add $0.029519 to the unchanged main trade's $13.668581. At twice the fee rate the grader's cost-sensitivity result is $12.650850; this rescoring reuses the action log.

Read [STRATEGY.md](STRATEGY.md) for the exact signals, risk budget and limitations. The observed 22 fills clear the dev floor, but a quieter unseen window may not generate 20 fills. The operator still needs to supply the required provenance/transcripts and perform submission; a transcript-free local trading grade does not establish prize eligibility.
