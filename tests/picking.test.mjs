import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isLocalHost, nextPick, pathsText } from '../src/assets/picking.mjs';

const at = (key, col = 'Hurt') => ({ key, col });
const none = { picked: new Set(), anchor: null };
const keys = (s) => [...s.picked].sort();

test('a plain click selects only that clip and plays it', () => {
  const s = nextPick({ picked: new Set(['a', 'b']), anchor: at('a') }, at('c'));
  assert.deepEqual(keys(s), ['c']);
  assert.deepEqual(s.anchor, at('c'));
  assert.equal(s.play, true);
});

test('⌘/Ctrl-click adds a clip, and removes it on a second click, without playing', () => {
  let s = nextPick({ picked: new Set(['a']), anchor: at('a') }, at('b'), { toggle: true });
  assert.deepEqual(keys(s), ['a', 'b']);
  assert.equal(s.play, false);
  s = nextPick(s, at('a'), { toggle: true });
  assert.deepEqual(keys(s), ['b']);
});

test('⌘/Ctrl-click with nothing selected starts a selection', () => {
  assert.deepEqual(keys(nextPick(none, at('a'), { toggle: true })), ['a']);
});

test('Shift-click adds every clip between the anchor and this one, in either direction', () => {
  const column = ['a', 'b', 'c', 'd', 'e'];
  const down = nextPick({ picked: new Set(['b']), anchor: at('b') }, at('d'), { range: true }, column);
  assert.deepEqual(keys(down), ['b', 'c', 'd']);
  assert.deepEqual(down.anchor, at('b'), 'the anchor stays, so a second Shift-click changes the end');
  const up = nextPick({ picked: new Set(['d']), anchor: at('d') }, at('a'), { range: true }, column);
  assert.deepEqual(keys(up), ['a', 'b', 'c', 'd']);
});

test('Shift-click keeps clips selected elsewhere', () => {
  const s = nextPick({ picked: new Set(['x', 'b']), anchor: at('b') }, at('c'), { range: true }, ['a', 'b', 'c']);
  assert.deepEqual(keys(s), ['b', 'c', 'x']);
});

test('Shift-click in another column, or with no anchor, adds just that clip', () => {
  const s = nextPick({ picked: new Set(['a']), anchor: at('a', 'Hurt') }, at('z', 'Win'), { range: true }, ['y', 'z']);
  assert.deepEqual(keys(s), ['a', 'z']);
  assert.deepEqual(s.anchor, at('z', 'Win'));
  assert.deepEqual(keys(nextPick(none, at('a'), { range: true }, ['a'])), ['a']);
});

test('the selection passed in is never changed', () => {
  const picked = new Set(['a']);
  nextPick({ picked, anchor: at('a') }, at('b'), { toggle: true });
  nextPick({ picked, anchor: at('a') }, at('b'), { range: true }, ['a', 'b']);
  assert.deepEqual([...picked], ['a']);
});

test('local paths are offered only on this computer', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'gallery.localhost', 'LOCALHOST']) assert.equal(isLocalHost(h), true, h);
  for (const h of ['pomodorozhong.github.io', 'localhost.example.com', '', undefined]) assert.equal(isLocalHost(h), false, String(h));
});

test('copied text has one line per clip: its local path, or its link when there is none', () => {
  const urls = ['https://x/clips/a.mp3', 'https://x/clips/b.mp3', 'https://x/clips/c.mp3'];
  assert.equal(pathsText(urls), urls.join('\n'));
  assert.equal(pathsText(urls, ['/repo/src/clips/a.mp3', null, '/repo/inbox/clips/c.mp3']),
    '/repo/src/clips/a.mp3\nhttps://x/clips/b.mp3\n/repo/inbox/clips/c.mp3');
});
