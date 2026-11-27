// makefun-diff, Faster: a faster drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly what makefun-diff 1.0.0's diffPatch returns for
// the same { old, new }: the same line split (after every "\n" only, a last
// line without one is a line too, equality by code units, newline included),
// the same edit script (common prefix, then common suffix, then Myers's
// greedy search from the first lines, furthest-into-old on each diagonal,
// deletion on a tie, no move past either end, no edge-diagonal pruning, every
// run of equal lines followed as far as it goes, first path to both ends),
// and the same patch text (header line, "@ os ol ns nl" hunks, 3 kept lines
// of context, deletions before insertions, "%" after a line with no newline).
//
// Speed comes from representation, not from a different answer:
//   - every distinct line is interned once to a small integer id, so the
//     search compares integers instead of strings;
//   - the search keeps, per depth d and diagonal k, only the furthest x in
//     one flat Int32Array (index d*d + k + d, stored as x + 1 so 0 marks an
//     unreachable diagonal), with no path object, no linked list and no
//     allocation inside the search loop; the exact same choices (guards,
//     tie-break, scan order) as the reference make the stored values
//     identical to its furthest points, so backtracking through them
//     rebuilds the reference's own path, run for run;
//   - the trace array is scratch memory reused across cases (it holds no
//     answer and no input: every slot the search reads was written during
//     this case's own search, a slot with no candidate written as 0), so no
//     per-case allocation or collection pauses;
//   - the patch is built from the split parts directly, with no per-line
//     string built during the search.
//
// Nothing is cached between cases: run() is pure per input.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** Scratch trace for the search, reused across cases (see the header). */
let trace = new Int32Array(0);
let traceCap = -1;
/** Grow the trace so depth d fits, keeping the same flat layout. */
function ensureTrace(d) {
  if (d <= traceCap) return;
  let ncap = traceCap < 0 ? 1024 : traceCap;
  while (d > ncap) ncap = ncap * 2 + 1;
  const next = new Int32Array((ncap + 1) * (ncap + 1));
  next.set(trace);
  trace = next;
  traceCap = ncap;
}

/**
 * The runs of the edit script of a (the old lines) into b (the new lines),
 * both Int32Array views of interned line ids, in order: [{ kind, count }].
 * The search is the reference's, with its furthest points kept in a flat
 * trace instead of linked path objects.
 */
function editRuns(a, aOff, n, b, bOff, m) {
  if (n === 0 && m === 0) return [];
  const aa = a.subarray(aOff, aOff + n);
  const bb = b.subarray(bOff, bOff + m);

  // Depth 0: the snake from the first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && aa[x] === bb[y]) {
    x++;
    y++;
  }
  ensureTrace(0);
  trace[0] = x + 1;
  let endD = 0;
  let endK = 0;
  if (x === n && y === m) {
    // The middle is already equal; the backtrack below reads trace[0] only.
  } else {
    outer: for (let d = 1; ; d++) {
      ensureTrace(d);
      const basePrev = (d - 1) * (d - 1);
      const baseCur = d * d;
      // k = -d: only the insertion from diagonal -d + 1 exists.
      {
        const xp1 = trace[basePrev] - 1;
        if (xp1 >= 0 && xp1 - (-d + 1) < m) {
          x = xp1;
          y = x + d;
          while (x < n && y < m && aa[x] === bb[y]) {
            x++;
            y++;
          }
          trace[baseCur] = x + 1;
          if (x === n && y === m) {
            endD = d;
            endK = -d;
            break outer;
          }
        } else {
          trace[baseCur] = 0;
        }
      }
      // Interior diagonals -d + 2 .. d - 2: both candidates exist.
      // Running indices: the deletion source, the insertion source and
      // this depth's slot all step by 2 as k steps by 2.
      let iDel = basePrev;
      let iAdd = basePrev + 2;
      let iCur = baseCur + 2;
      for (let k = -d + 2; k <= d - 2; k += 2, iDel += 2, iAdd += 2, iCur += 2) {
        const xm1 = trace[iDel] - 1;
        const xp1 = trace[iAdd] - 1;
        // A deletion consumes old line xm1 (it must exist); an insertion
        // consumes new line xp1 - (k + 1) (it must exist). The candidate's
        // x, or -1 when it is not one: the further x wins, the deletion's
        // on a tie (delX >= insX), with no branch on the choice.
        const delX = xm1 >= 0 && xm1 < n ? xm1 + 1 : -1;
        const insX = xp1 >= 0 && xp1 - (k + 1) < m ? xp1 : -1;
        if (delX < 0 && insX < 0) {
          trace[iCur] = 0;
          continue;
        }
        x = delX >= insX ? delX : insX;
        y = x - k;
        while (x < n && y < m && aa[x] === bb[y]) {
          x++;
          y++;
        }
        trace[iCur] = x + 1;
        if (x === n && y === m) {
          endD = d;
          endK = k;
          break outer;
        }
      }
      // k = d: only the deletion from diagonal d - 1 exists.
      {
        const xm1 = trace[basePrev + 2 * d - 2] - 1;
        if (xm1 >= 0 && xm1 < n) {
          x = xm1 + 1;
          y = x - d;
          while (x < n && y < m && aa[x] === bb[y]) {
            x++;
            y++;
          }
          trace[baseCur + 2 * d] = x + 1;
          if (x === n && y === m) {
            endD = d;
            endK = d;
            break outer;
          }
        } else {
          trace[baseCur + 2 * d] = 0;
        }
      }
    }
  }

  // Backtrack the reference's own path: at each depth the move into (d, k)
  // is recomputed from the stored depths below it, with the same guards and
  // tie-break, so the walk visits the same diagonals it did.
  const rev = [];
  let k = endK;
  for (let d = endD; d >= 1; d--) {
    const basePrev = (d - 1) * (d - 1);
    let moveX;
    let isDelete;
    if (k === -d) {
      moveX = trace[basePrev] - 1;
      isDelete = false;
    } else if (k === d) {
      moveX = trace[basePrev + 2 * d - 2];
      isDelete = true;
    } else {
      const xm1 = trace[basePrev + k + d - 2] - 1;
      const xp1 = trace[basePrev + k + d] - 1;
      const canRemove = xm1 >= 0 && xm1 < n;
      const canAdd = xp1 >= 0 && xp1 - (k + 1) < m;
      if (canRemove && (!canAdd || xm1 >= xp1 - 1)) {
        moveX = xm1 + 1;
        isDelete = true;
      } else {
        moveX = xp1;
        isDelete = false;
      }
    }
    const snake = trace[d * d + k + d] - 1 - moveX;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: isDelete ? DELETE : INSERT, count: 1 });
    k = isDelete ? k - 1 : k + 1;
  }
  const first = trace[0] - 1;
  if (first > 0) rev.push({ kind: KEEP, count: first });
  rev.reverse();
  // Merge neighbours of one kind, as the reference's path components do.
  const runs = [];
  for (const r of rev) {
    const last = runs.at(-1);
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const oldLast = oldParts.length - 1;
  const newLast = newParts.length - 1;
  const n = oldLast + (oldParts[oldLast] !== '' ? 1 : 0);
  const m = newLast + (newParts[newLast] !== '' ? 1 : 0);

  // Intern each distinct line part once; a token is the part's id shifted
  // with one bit for whether the line ends in "\n" (every line but possibly
  // the last does), so two lines share a token exactly when the reference
  // calls them equal.
  const ids = new Map();
  let nextId = 0;
  const intern = (s) => {
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    return id;
  };
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < oldLast; i++) a[i] = intern(oldParts[i]) * 2 + 1;
  if (oldParts[oldLast] !== '') a[oldLast] = intern(oldParts[oldLast]) * 2;
  for (let i = 0; i < newLast; i++) b[i] = intern(newParts[i]) * 2 + 1;
  if (newParts[newLast] !== '') b[newLast] = intern(newParts[newLast]) * 2;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a, prefix, n - prefix - suffix, b, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  // A line as the patch writes it: its op, the line, a newline, and "%" on a
  // line of its own when it had none. A line ends in "\n" exactly when it is
  // not its text's last split part.
  const written = (op, parts, i) =>
    i < parts.length - 1 ? `${op}${parts[i]}\n` : `${op}${parts[i]}\n%\n`;
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, oldParts, at));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, oldParts, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, newParts, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, oldParts, at));
  }
  return out.join('');
}
