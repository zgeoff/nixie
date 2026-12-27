import type { Impact } from '@heynixie/kernel';

export const IMAGE_SUBJECT_TYPE = 'images.image' as const;

// One subject for each provider that the user connects, each time.
export const CONNECTION_SUBJECT_TYPE = 'images.connection';

export const IMAGE_KINDS = {
  catalogue: 'images.catalogue',
  drawn: 'images.drawn',
  imported: 'images.imported',
  named: 'images.named',
  pinned: 'images.pinned',
  unpinned: 'images.unpinned',
  connected: 'images.connected',
  disconnected: 'images.disconnected',
} as const;

// The sizes that every provider draws at.
export const IMAGE_SIZES = ['1024x1024', '1536x1024', '1024x1536'] as const;

export const IMAGE_LIMITS = {
  promptCharacters: 4000,
  nameCharacters: 200,
  references: 4,

  // a stored picture, so any of them can be sent to a provider whole
  storedBytes: 8 * 1024 * 1024,

  // the long side an imported picture is shrunk to
  importLongEdge: 2048,

  // a picture past this is refused from its header, before it decodes
  pixels: 25_000_000,
} as const;

export const DRAW_TIMES = {
  // how long a provider may stay silent
  timeLimitMs: 120_000,

  // how long the caller waits for the picture
  waitMs: 130_000,

  // no wait between tries ends later than this after the call began
  retryWithinMs: 15_000,

  // the waits after a failure whose provider names none, so 3 tries in all
  retryWaitsMs: [1000, 2000],
} as const;

export const SOURCES_EVERY_MS = 60 * 60 * 1000;

export const CHANGES_IMAGES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const READS_IMAGES: Impact = { ...CHANGES_IMAGES, changesData: false };
export const ERASES_IMAGE: Impact = { ...CHANGES_IMAGES, undoable: false };
