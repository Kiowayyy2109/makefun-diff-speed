# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Kiowayyy2109/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Kiowayyy2109/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0 — same patch string as the house reference on every input, measured **~3.8× faster**: ~395 ms per 4-case practice set vs 1510 ms for the baseline on the same machine. The house reference spends its time allocating one linked-list path object per diagonal per edit step and comparing whole line strings in its snakes. This module interns every line to a small integer id (one Map per case, so equal lines share one id and a line comparison is one integer comparison), runs the exact same greedy Myers search — same diagonals, same deletion-wins-ties choice, same snakes, no edge pruning — on a compact V trace (one row per edit depth, only the live diagonals, stored as x+2 in Uint16Array/Int32Array, padded so the diagonal reads never leave the row), backtracks the one path the reference's forward search would have taken, and renders the patch by the reference's own rules. Byte-identical output verified against the reference on the kit's 4 practice cases plus 1027 randomized fuzz cases (empty texts, no trailing newline, CRLF, identical texts, swaps, block moves, up to 10k lines). Nothing is cached from one case to the next.

## Run it

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```
