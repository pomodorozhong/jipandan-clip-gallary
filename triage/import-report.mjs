// What an import did, for the line shown after Import is clicked (triage/triage.js gets it as
// window.clipImport). The import list marks each file before Import; this keeps the counts after.

// The parts of the line, as [message key, count] pairs in the order shown: always how many were
// imported, then only the counts that are not zero. `found` is the import list as planned
// (dupOf, sameAs, done, checked, renamed, audio on each file), `added` the clips imported, and
// `isDropped(clip)` says whether a gallery clip was dropped.
export function importReport(found, added, isDropped) {
  const audio = new Set(added.map((c) => c.audio));
  const count = (test) => found.filter(test).length;
  const parts = [
    ['import.done.imported', added.length],
    ['import.done.already', count((f) => f.dupOf && !isDropped(f.dupOf))],
    ['import.done.droppedBefore', count((f) => f.dupOf && isDropped(f.dupOf))],
    ['import.done.repeats', count((f) => f.sameAs)],
    ['import.done.renamed', count((f) => !f.done && f.renamed && audio.has(f.audio))],
    ['import.done.leftOut', count((f) => !f.done && !f.checked)],
  ];
  return parts.filter(([key, n], i) => i === 0 || n > 0);
}
