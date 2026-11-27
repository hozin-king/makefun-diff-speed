# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/hozin-king/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/hozin-king/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Entry for the [make.fun](https://make.fun) bounty **"Diff two texts faster, 27 November 2026"** — `solve.js`, a faster drop-in for makefun-diff 1.0.0 that returns exactly the same patch for every input, and `main.ts`, the kit's driver, which answers every case of `/input/cases.json` with it and writes `/output/answers.json`. Free entry, $100 pot, top 10 paid.

## How it is faster

The answer is the reference's own, bit for bit — only the representation changes:

1. **Intern the lines.** Every distinct line is mapped once to a small integer id (one bit carries whether the line ends in `\n`), so the search compares integers instead of strings.
2. **Myers without objects.** The reference keeps a linked path object per diagonal per depth. This search keeps, per depth `d` and diagonal `k`, only the furthest `x` in one flat `Int32Array` (index `d*d + k + d`, stored as `x + 1`, `0` for unreachable), with no allocation inside the loop. The same guards, the same tie-break (deletion wins), the same scan order, so the stored values are the reference's own furthest points, and backtracking through them rebuilds the reference's own path, run for run.
3. **Scratch trace, reused.** The trace array is reused across cases (it holds no answer and no input: every slot the search reads was written during that case's own search, a slot with no candidate written as `0`), so there is no per-case allocation or collection pause.
4. **Patch from the parts.** The patch is built from the split parts directly, with no per-line string built during the search.

Everything is deterministic: no clock, no network, no randomness, nothing cached from one case to the next. Each `run()` is pure per input.

## Practice-set result

Correct on every case of the kit's practice set (4/4 byte-identical to makefun-diff 1.0.0), and on 3,224 differential fuzz cases plus 8 further generator-drawn cases (2 fresh seeds, 4 cases each).

Run locally with the kit's practice set (from the unpacked kit):

```sh
MAKEFUN_INPUT_DIR=../diff-speed-01-run-20261126-kit/practice/input \
MAKEFUN_OUTPUT_DIR=out node main.ts
```

| entry | CPU time, whole `main.ts` run (4 cases) |
|-------|----------------------------------------:|
| makefun-diff 1.0.0 (house baseline) | ~1.78 s |
| **makefun-diff, Faster (this entry)** | **~0.81 s** |

About 2.2× faster than the house baseline on this machine (process CPU time, 3 runs each).

## License

MIT — see [LICENSE](LICENSE).

<sub>Entered on [make.fun](https://make.fun/?ref=adzszaeb&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
