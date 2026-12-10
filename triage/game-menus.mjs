// The game menus in the import's "Pick a game for each folder" step (triage/triage.js gets this as
// window.clipGameMenus). Each menu is a placeholder, every game A–Z, then "+ New game…".

export const NEW_GAME = '+'; // the value of "+ New game…"; the placeholder's value is ''

// A menu's choices as [value, text] pairs. `words` is { pick, add }: the placeholder and "+ New game…"
// in the page's language.
export function gameChoices(games, words) {
  return [['', words.pick], ...games.map((g) => [g, g]), [NEW_GAME, words.add]];
}

// Put the placeholder and "+ New game…" into a new language, in place. Game names, the chosen game and
// games added with "+ New game…" (which are only in the menus until Done) all stay as they are.
// `options` is a list of { value, text }, such as a <select>'s options.
export function relabelGameChoices(options, words) {
  for (const o of options) {
    if (o.value === '') o.text = words.pick;
    else if (o.value === NEW_GAME) o.text = words.add;
  }
}
