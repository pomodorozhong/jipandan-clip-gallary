// Tests for triage/import-report.mjs, the line the triage page shows after an import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importReport } from '../triage/import-report.mjs';
import { MESSAGES, mergeTables, translate } from '../src/assets/i18n.mjs';
import { MESSAGES as TRIAGE } from '../triage/messages.mjs';

const ALL = mergeTables(MESSAGES, TRIAGE);
const isDropped = (c) => Boolean(c.dropped);
const line = (lang, parts) => parts.map(([key, n]) => translate(ALL, lang, key, { n })).join(' · ');

// An import list as plan() in triage/triage.js leaves it.
const kept = { title: 'kept' };
const dropped = { title: 'gone', dropped: true };
const first = { audio: 'clips/a.mp3', checked: true, done: false, renamed: false };
const found = [
  first,
  { audio: 'clips/b-2.mp3', checked: true, done: false, renamed: true },
  { audio: 'clips/c.mp3', checked: false, done: false, renamed: false },
  { dupOf: kept, audio: '', checked: false, done: true },
  { dupOf: kept, audio: '', checked: false, done: true },
  { dupOf: dropped, audio: '', checked: false, done: true },
  { sameAs: first, audio: '', checked: false, done: true },
];

test('counts what was imported, skipped and saved under a new name', () => {
  const added = [{ audio: 'clips/a.mp3' }, { audio: 'clips/b-2.mp3' }];
  assert.deepEqual(importReport(found, added, isDropped), [
    ['import.done.imported', 2],
    ['import.done.already', 2],
    ['import.done.droppedBefore', 1],
    ['import.done.repeats', 1],
    ['import.done.renamed', 1],
    ['import.done.leftOut', 1],
  ]);
});

test('leaves out counts that are zero, but always says how many were imported', () => {
  const plain = [{ audio: 'clips/a.mp3', checked: true, done: false, renamed: false }];
  assert.deepEqual(importReport(plain, [{ audio: 'clips/a.mp3' }], isDropped), [['import.done.imported', 1]]);
  assert.deepEqual(importReport(plain, [], isDropped), [['import.done.imported', 0]]);
});

test('a renamed file counts only once it was imported', () => {
  const renamed = [{ audio: 'clips/b-2.mp3', checked: true, done: false, renamed: true }];
  assert.deepEqual(importReport(renamed, [], isDropped), [['import.done.imported', 0]]);
});

test('the line reads in both languages', () => {
  const parts = [['import.done.imported', 3], ['import.done.already', 8], ['import.done.renamed', 1]];
  assert.equal(line('en', parts), 'Imported 3 clips · skipped 8 already imported · 1 saved as …-2');
  assert.equal(line('zh-Hant', parts), '已匯入 3 個片段 · 略過 8 個已經匯入的 · 1 個存成 …-2');
  const rest = [['import.done.imported', 1], ['import.done.droppedBefore', 1], ['import.done.repeats', 2], ['import.done.leftOut', 4]];
  assert.equal(line('en', rest), 'Imported 1 clip · skipped 1 dropped before · skipped 2 repeats · 4 not selected');
  assert.equal(line('zh-Hant', rest), '已匯入 1 個片段 · 略過 1 個之前已捨棄的 · 略過 2 個重複的 · 4 個沒有選取');
});
