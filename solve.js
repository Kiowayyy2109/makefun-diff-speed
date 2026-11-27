// Fast drop-in for makefun-diff 1.0.0 — "Diff two texts faster, 27 November 2026".
//
// Same answer as makefun-diff 1.0.0 on every input, faster: the house reference
// spends its time allocating one linked-list path object per diagonal per edit
// step and comparing whole line strings in its snakes. This module instead
// interns every line to a small integer id (one Map per case, so equal lines
// share one id and a line comparison is one integer comparison), runs the
// exact same greedy Myers search — same diagonals, same deletion-wins-ties
// choice, same snakes, no edge pruning — on a compact V trace, and backtracks
// the one path the reference's forward search would have taken. The patch is
// then rendered by the reference's own rules (common prefix/suffix, change
// runs, hunks of 3 kept lines, deletions before insertions, "%" after a line
// with no newline).
//
// The trace is one row per edit depth d, each row holding only the live
// diagonals k = -d, -d+2, ..., d (the reference visits exactly these), stored
// as x+2 in a Uint16Array when the old text is short enough (Int32Array
// otherwise), padded by two slots on each side so the diagonal reads never
// leave the row and the padding itself reads as "no path". That keeps the
// search at one tight loop per live diagonal and the trace at about half the
// entries a full V table would hold.
//
// Nothing is cached from one case to the next: every run() interns its own
// two texts and throws its maps away.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const out = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      if (start < text.length) out.push(text.slice(start));
      break;
    }
    out.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  return out;
}

/**
 * The runs of the edit script of a into b: [{ kind, count }], in order, by the
 * reference's rule (greedy Myers from the first lines, deletion wins ties, no
 * edge pruning, snakes follow every run of equal lines). a and b are
 * Int32Arrays of interned line ids.
 *
 * The V trace is one Int32Array row per d: trace[d][k + d] is the old
 * position x plus 2 (so 0 means "no path on that diagonal" and a fresh
 * zero-filled row needs no sentinel fill), the furthest path of d edits
 * reaches on diagonal k after its snake.
 */
function myersRuns(a, b) {
  const oldLen = a.length;
  const newLen = b.length;
  // Rows are padded by 2 on each side (stored x+2 at index k+d+2) so the
  // diagonal reads never go out of bounds: slots 0,1 and the tail hold 0
  // (absent), which is exactly the sentinel the edge diagonals need.
  const trace = [];
  const Row = oldLen + 2 <= 65535 ? Uint16Array : Int32Array;
  let row = new Row(5);
  let x = -1;
  let y = -1;
  while (x + 1 < oldLen && y + 1 < newLen && a[x + 1] === b[y + 1]) { ++x; ++y; }
  row[2] = x + 2;
  trace.push(row);
  if (x + 1 >= oldLen && y + 1 >= newLen) {
    return x + 1 > 0 ? [{ kind: KEEP, count: x + 1 }] : [];
  }
  const maxEdit = oldLen + newLen;
  let D = -1;
  let K = 0;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const prev = trace[d - 1];
    row = new Row(2 * d + 5);
    trace.push(row);
    // Only the diagonals k = -d, -d+2, ..., d are live at depth d (the
    // reference visits exactly these); i counts them, k = -d + 2i.
    for (let i = 0, k = -d, ii = 0; i <= d; i++, k += 2, ii += 2) {
      const sDown = prev[ii];
      const sUp = prev[ii + 2];
      const xd = sDown !== 0 && sDown <= oldLen ? sDown - 1 : -2;
      const xi = sUp !== 0 && sUp - 2 - k < newLen ? sUp - 2 : -2;
      if (xd === -2 && xi === -2) continue;
      let xx = xd >= xi ? xd : xi;
      let yy = xx - k;
      while (xx + 1 < oldLen && yy + 1 < newLen && a[xx + 1] === b[yy + 1]) { ++xx; ++yy; }
      row[ii + 2] = xx + 2;
      if (xx + 1 >= oldLen && yy + 1 >= newLen) { D = d; K = k; break outer; }
    }
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack the reference's path from (D, K), undoing each edit and snake.
  const rev = [];
  x = trace[D][K + D + 2] - 2;
  y = x - K;
  let k = K;
  for (let d = D; d >= 1; d--) {
    const prev = trace[d - 1];
    const j = k + d;
    const sDown = prev[j];
    const sUp = prev[j + 2];
    const canRemove = sDown !== 0 && sDown - 1 < oldLen;
    const canAdd = sUp !== 0 && sUp - 2 - k < newLen;
    const byDel = canRemove ? sDown - 1 : -2;
    const byIns = canAdd ? sUp - 2 : -2;
    const del = byDel >= byIns;
    const pk = del ? k - 1 : k + 1;
    const px = prev[pk + d + 1] - 2;
    const py = px - pk;
    const ex = del ? px + 1 : px;
    const keeps = x - ex;
    if (keeps > 0) rev.push({ kind: KEEP, count: keeps });
    rev.push({ kind: del ? DELETE : INSERT, count: 1 });
    x = px;
    y = py;
    k = pk;
  }
  if (x + 1 > 0) rev.push({ kind: KEEP, count: x + 1 });

  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aStr = splitLines(input.old);
  const bStr = splitLines(input.new);
  const n = aStr.length;
  const m = bStr.length;

  // Intern both texts' lines to integer ids (one map, so a line shared by
  // both texts gets one id and every line comparison is an integer one).
  const ids = new Map();
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = aStr[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    a[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = bStr[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    b[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  for (const r of mid) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  if (suffix > 0) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === KEEP) last.count += suffix;
    else runs.push({ kind: KEEP, count: suffix });
  }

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
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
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
      for (; at < c.o; at++) out.push(written('=', aStr[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aStr[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bStr[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aStr[at]));
  }
  return out.join('');
}
