// Selecting several clips on the board, and what "Copy paths" copies. Pure functions (no DOM), shared by
// src/assets/app.js and the tests. Pages load this module before app.js and put it on `window.picking`.
//
// A selection is { picked, anchor }: `picked` is a Set of clip keys (their `audio` values, which stay the
// same when the triage page reloads the clips), and `anchor` is the last chip clicked, as { key, col }.

// The next selection after a click on `target` ({ key, col }).
//   plain click         select only this clip, and play it
//   ⌘/Ctrl-click        add or remove this clip
//   Shift-click         add every clip from the anchor to this one, when both are in the same column;
//                       otherwise add or remove this clip, as ⌘/Ctrl-click does
// `column` is the keys of the chips in the target's column, in board order.
export function nextPick({ picked, anchor }, target, { toggle = false, range = false } = {}, column = []) {
  if (range && anchor && anchor.col === target.col) {
    const a = column.indexOf(anchor.key);
    const b = column.indexOf(target.key);
    if (a >= 0 && b >= 0) {
      const out = new Set(picked);
      column.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((k) => out.add(k));
      return { picked: out, anchor, play: false };
    }
  }
  if (toggle || range) {
    const out = new Set(picked);
    if (out.has(target.key)) out.delete(target.key); else out.add(target.key);
    return { picked: out, anchor: target, play: false };
  }
  return { picked: new Set([target.key]), anchor: target, play: true };
}

// Whether the page runs on this computer, where the triage server can say where the clips are.
export function isLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
}

// The text "Copy paths" copies: one line per clip, its full path on this computer when the server gave
// one, else its web link.
export function pathsText(urls, localPaths = []) {
  return urls.map((url, i) => (typeof localPaths[i] === 'string' && localPaths[i] ? localPaths[i] : url)).join('\n');
}
