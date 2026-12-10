// Tests for triage/game-menus.mjs, the game menus in the import's "Pick a game for each folder" step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES } from '../triage/messages.mjs';
import { NEW_GAME, gameChoices, relabelGameChoices } from '../triage/game-menus.mjs';

const words = (lang) => ({ pick: MESSAGES[lang]['game.pick'], add: MESSAGES[lang]['game.new'] });
// A <select>'s options, as far as the menus use them.
const menu = (choices) => choices.map(([value, text]) => ({ value, text }));

test('a game menu is the placeholder, every game, then "+ New game…"', () => {
  assert.deepEqual(gameChoices(['REPO', '天堂'], words('en')), [['', 'Pick a game…'], ['REPO', 'REPO'], ['天堂', '天堂'], [NEW_GAME, '+ New game…']]);
  assert.deepEqual(gameChoices([], words('zh-Hant')), [['', '選擇遊戲…'], [NEW_GAME, '+ 新遊戲…']]);
});

test('switching language relabels the placeholder and "+ New game…", and nothing else', () => {
  const options = menu(gameChoices(['REPO'], words('zh-Hant')));
  options.splice(2, 0, { value: 'Far Far West', text: 'Far Far West' }); // added with "+ New game…" before Done
  relabelGameChoices(options, words('en'));
  assert.deepEqual(options.map((o) => o.text), ['Pick a game…', 'REPO', 'Far Far West', '+ New game…']);
  relabelGameChoices(options, words('zh-Hant'));
  assert.deepEqual(options.map((o) => o.text), ['選擇遊戲…', 'REPO', 'Far Far West', '+ 新遊戲…']);
  assert.deepEqual(options.map((o) => o.value), ['', 'REPO', 'Far Far West', NEW_GAME]);
});
