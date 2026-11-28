# Diff Two Texts Faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/PixelFoundryLab/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/PixelFoundryLab/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every `{ old, new }` case with the exact same `makefun-diff/1` patch the reference returns — same lines, same Myers greedy search with the same tie-break (deletion wins when both reach one point), same hunks — but runs about 2.3x faster on the practice set.

## How it is faster

- Lines are hashed to integer ids once per case, so every comparison in the search is an integer compare instead of a string compare.
- The Myers search runs on typed arrays: the V table is one flat `Int32Array`, grown as the edit distance grows, and the edit script is rebuilt by backtracking from the stored V rows instead of carrying a linked list of run components on every path.
- The patch writer follows the reference's hunk rules exactly (3 kept lines of context, runs at most 6 kept lines apart share a hunk).

## Layout

- `main.ts` — the driver the harness runs: reads `/input/cases.json`, answers each case with `run`, writes `/output/answers.json`. Turns V8's incremental marking off first, as the house baseline does.
- `solve.js` — the entry: `run(input)` returns makefun-diff's answer for one case, as one JSON string.

## Check it

Grade it on the practice set the way the server does (from the kit directory):

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process
```
