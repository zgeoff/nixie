// A skill that a feature brings comes with nixie.
export const INCLUDED_PROBLEM = 'This skill comes with nixie, so nobody can change it.';
export const SKILL_CHANGED = 'The skill has changed since then. Nothing was undone.';

export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
