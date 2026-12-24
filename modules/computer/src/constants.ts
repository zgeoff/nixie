export const COMPUTER_KINDS = {
  viewed: 'computer.viewed',
  opened: 'computer.opened',
  filesChanged: 'computer.files-changed',
  takenOver: 'computer.taken-over',
  handedBack: 'computer.handed-back',
  asked: 'computer.asked',
  askEnded: 'computer.ask-ended',

  // a site whose sign-in is to go from the browser
  siteNoted: 'computer.site-noted',
} as const;

export const DESKTOP_SUBJECT_TYPE = 'computer.desktop';
export const VIEW_SUBJECT_TYPE = 'computer.view';
export const CLEARING_SUBJECT_TYPE = 'computer.clearing';

// The one sandbox of the kind.
export const DESKTOP_KEY = 'main';

// Why the desktop's subject is held while a person has it.
export const TAKEN_OVER = 'computer.taken-over';

// An act has a minute, and its caller waits ten seconds past that, so it hears that no answer came.
export const ACT_LIMIT_MS = 60_000;
export const PAST_LIMIT_MS = 10_000;
export const PART_CHARACTERS = 20_000;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_TYPED_CHARACTERS = 1000;
export const MAX_SCROLL_STEPS = 50;
export const HAND_BACK_AFTER_MS = 30 * 60_000;
export const HAND_OVER_LAPSES_AFTER_MS = 60 * 60_000;

// How long the desktop stays awake after its last use.
export const AWAKE_AFTER_USE_MS = 30 * 60_000;

// How long the desktop counts as in use by the assistant after an act.
export const ACTING_FOR_MS = 5000;
