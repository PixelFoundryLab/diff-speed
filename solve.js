// Fast drop-in for makefun-diff 1.0.0 (diff-speed-01-run-20261126).
//
// Same answers as makefun-diff, byte for byte, on every input. The reference
// (vendor/makefun-diff/index.js, derived from jsdiff 9.0.0) spends its time
// allocating one path object per Myers cell plus a linked list of run
// components per path. This module does the same search — same diagonals,
// same tie-break (deletion wins when both reach one point), same "follow
// equal lines as far as they go" — but on integer line ids in typed arrays,
// storing the V table flat and rebuilding the script by backtracking.
//
// Lines: a text is cut after every "\n" (the only separator; a "\r" is part
// of its line), and a last line with no "\n" is a line too. Two lines are
// equal only when they are the same code units, newline or its absence
// included. The patch format is makefun-diff/1, identical to the reference.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;

/** Split a text into its lines, each with its "\n" except a last line without one. */
function tokenize(text, map, lines, ids) {
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    let line;
    if (nl === -1) {
      line = text.slice(start);
      start = len;
    } else {
      line = text.slice(start, nl + 1);
      start = nl + 1;
    }
    lines.push(line);
    let id = map.get(line);
    if (id === undefined) {
      id = map.size;
      map.set(line, id);
    }
    ids.push(id);
  }
}

/**
 * The runs of the edit script of oldIds into newIds: [{ kind, count }], in
 * order. The forward greedy Myers search, exactly as the reference states
 * it: for d = 0, 1, 2, ... and each diagonal k = x - y from -d to d in
 * steps of 2, the furthest point a path of d edits reaches on k is one old
 * line past the furthest (d-1)-point on k - 1 (a deletion) or one new line
 * past the furthest (d-1)-point on k + 1 (an insertion), whichever lies
 * further into the old text, the deletion when both reach one point; a move
 * past the end of either text is no candidate; from that point the path
 * keeps every line equal in both texts as far as it can. The first path to
 * reach both ends is the script.
 *
 * Positions are counts: x old lines and y new lines consumed, y = x - k.
 * V is stored flat: row d starts at d*d and holds 2d+1 entries, index k+d.
 * A stored value of -1 means that diagonal was not reached at that d.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  // Growable flat V table; row d needs (d+1)^2 entries in total.
  let maxD = 1024;
  let V = new Int32Array((maxD + 1) * (maxD + 1));
  const grow = (d) => {
    const need = (d + 1) * (d + 1);
    while ((maxD + 1) * (maxD + 1) < need) maxD *= 2;
    const grown = new Int32Array((maxD + 1) * (maxD + 1));
    grown.set(V);
    V = grown;
  };

  let D = -1;
  outer: for (let d = 0; ; d++) {
    if ((d + 1) * (d + 1) > V.length) grow(d);
    const row = d * d;
    if (d === 0) {
      let x = 0;
      while (x < n && x < m && a[x] === b[x]) x++;
      V[0] = x;
      if (x === n && x === m) {
        D = 0;
        break outer;
      }
      continue;
    }
    const prev = (d - 1) * (d - 1);
    // Edge k = -d: only an insertion, from V[d-1][-(d-1)] at prev + 0.
    {
      const v = V[prev];
      let x = -1;
      if (v >= 0 && v + d <= m) x = v;
      if (x >= 0) {
        let y = x + d;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        V[row] = x;
        if (x === n && y === m) {
          D = d;
          break outer;
        }
      } else {
        V[row] = -1;
      }
    }
    // Interior k: both candidates, reached by running indices (each step +2).
    let delIdx = prev;
    let insIdx = prev + 2;
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const vD = V[delIdx];
      const vI = V[insIdx];
      const xDel = vD >= 0 && vD < n ? vD + 1 : -1;
      const xIns = vI >= 0 && vI - k <= m ? vI : -1;
      delIdx += 2;
      insIdx += 2;
      if (xDel < 0 && xIns < 0) {
        V[row + k + d] = -1;
        continue;
      }
      // Further into the old text wins; a tie goes to the deletion.
      let x = xDel >= xIns ? xDel : xIns;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      V[row + k + d] = x;
      if (k === n - m && x === n) {
        D = d;
        break outer;
      }
    }
    // Edge k = d: only a deletion, from V[d-1][d-1] at prev + 2(d-1).
    {
      const v = V[prev + 2 * (d - 1)];
      let x = -1;
      if (v >= 0 && v < n) x = v + 1;
      if (x >= 0) {
        let y = x - d;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        V[row + 2 * d] = x;
        if (x === n && y === m) {
          D = d;
          break outer;
        }
      } else {
        V[row + 2 * d] = -1;
      }
    }
  }

  // Backtrack from (n, m) on diagonal n - m, undoing the same choices.
  // The snake at depth d starts where the edit landed (the chosen
  // candidate's x), so its length is read off V, not walked back line by
  // line: walking back by comparing lines can overshoot the edit point,
  // because the lines just before it may happen to be equal too.
  const rev = [];
  const push = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let x = n;
  let y = m;
  let d = D;
  let k = n - m;
  for (;;) {
    if (d === 0) {
      if (x > 0) push(KEEP, x);
      break;
    }
    const prev = (d - 1) * (d - 1);
    const lo = -(d - 1);
    const hi = d - 1;
    let xDel = -1;
    if (k - 1 >= lo && k - 1 <= hi) {
      const v = V[prev + (k - 1) + (d - 1)];
      if (v >= 0 && v < n) xDel = v + 1;
    }
    let xIns = -1;
    if (k + 1 >= lo && k + 1 <= hi) {
      const v = V[prev + (k + 1) + (d - 1)];
      if (v >= 0 && v - k <= m) xIns = v;
    }
    if (xDel >= xIns) {
      // Deletion: the edit landed at (xDel, xDel - k), then snaked to (x, y).
      const keep = x - xDel;
      if (keep > 0) push(KEEP, keep);
      push(DELETE, 1);
      x = xDel - 1;
      y = xDel - k;
      k--;
    } else {
      // Insertion: the edit landed at (xIns, xIns - k), then snaked to (x, y).
      const keep = x - xIns;
      if (keep > 0) push(KEEP, keep);
      push(INSERT, 1);
      x = xIns;
      y = xIns - k - 1;
      k++;
    }
    d--;
  }
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new (the header's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // One shared line table per case, so the same line in both texts is one id.
  const map = new Map();
  const aLines = [];
  const bLines = [];
  const aIdList = [];
  const bIdList = [];
  tokenize(input.old, map, aLines, aIdList);
  tokenize(input.new, map, bLines, bIdList);
  const a = aLines;
  const b = bLines;
  const aIds = Int32Array.from(aIdList);
  const bIds = Int32Array.from(bIdList);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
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
    let c = changes[changes.length - 1];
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
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
