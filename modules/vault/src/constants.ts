import type { Impact } from '@heynixie/kernel';

export const VAULT_FEATURE_NAME = 'vault';

export const ENTRY_KINDS = {
  added: 'vault.entry-added',
  changed: 'vault.entry-changed',
  overdue: 'vault.entry-overdue',
} as const;

export const GROUP_KINDS = {
  added: 'vault.group-added',
  removed: 'vault.group-removed',
  defaultSet: 'vault.default-set',
} as const;

export const PAGE_KINDS = { kept: 'vault.page-kept' } as const;
export const ENTRY_SUBJECT_TYPE = 'vault.entry';
export const GROUP_SUBJECT_TYPE = 'vault.group';
export const PAGE_SUBJECT_TYPE = 'vault.page';

// What each password is to the log, which secrets keeps and erases.
export const SECRET_SUBJECT_TYPE = 'secrets.secret';
export const FIRST_GROUP_NAME = 'default';

// A password shorter than this stays readable in what comes back from a page.
const SHORTEST_CUT_LENGTH = 8;

export const TOO_SHORT_WARNING = `The password is shorter than ${String(SHORTEST_CUT_LENGTH)} characters, so nixie can’t cut it out of a text that repeats it.`;
export const UNKNOWN_LENGTH_WARNING = `The password is locked, so nixie can’t tell its length. One shorter than ${String(SHORTEST_CUT_LENGTH)} characters isn’t cut out of a text that repeats it.`;
export const CARDS_OFF_MESSAGE = 'A card takes no change while the wallet is off.';

export const CHANGES_VAULT: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_VAULT: Impact = { ...CHANGES_VAULT, changesData: false };
export const ERASES_VAULT: Impact = { ...CHANGES_VAULT, undoable: false };
