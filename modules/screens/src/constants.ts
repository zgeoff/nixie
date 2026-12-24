import type { Impact } from '@heynixie/kernel';
import { LAYOUT_LIMITS } from '@heynixie/screen-page';

export const SCREEN_TYPE = 'screens.screen';
export const LAYOUT_TYPE = 'screens.layout';
export const WIDGET_TYPE = 'screens.widget';
export const INSTANCE_TYPE = 'screens.instance';
export const PACKAGE_TYPE = 'screens.package';

export const SCREEN_KINDS = {
  connected: 'screens.connected',
  disconnected: 'screens.disconnected',
  switched: 'screens.switched',
  removed: 'screens.removed',
  shown: 'screens.shown',
  idleSet: 'screens.idle-set',
  pictureKept: 'screens.picture-kept',
  layoutSet: 'screens.layout-set',
  layoutRestored: 'screens.layout-restored',
  placed: 'screens.placed',
  tapped: 'screens.tapped',
} as const;

export const LAYOUT_KINDS = {
  saved: 'screens.layout-saved',
  removed: 'screens.layout-removed',
} as const;

export const INSTANCE_KINDS = {
  changed: 'screens.instance-changed',
  retired: 'screens.instance-retired',
  restored: 'screens.instance-restored',
} as const;

export const PUBLISHED_KIND = 'screens.published';
export const PACKAGE_KIND = 'screens.package-added';

// A widget's version as its versioned item keeps it, whose clear part names each file it added.
export const WIDGET_KIND_PREFIX = 'screens.widget-';
export const MIB = 1024 * 1024;
export const MINUTE_MS = 60_000;

// A screen still counts as online this long after its last connection closes.
export const ONLINE_GRACE_MS = 60_000;

export const WIDGET_LIMITS = {
  files: 128,
  bytes: 8 * MIB,
  manifestBytes: 32 * 1024,
  htmlChars: 200_000,
  inputBytes: 16 * 1024,
  packages: 20,
  images: 20,
  sources: 8,
} as const;

export const REFRESH_MINUTES = { min: 5, max: 1440 } as const;
export const MARKDOWN_CHARS = 20_000;
export const IDLE_BLOCKS = 8;

// How often a screen's taps may start a turn of the assistant.
export const WAKES = { count: 6, withinMs: 60 * MINUTE_MS } as const;
export const PAGE_MEMORY = { views: 16, errors: 20 } as const;
export const REGION_COUNT = LAYOUT_LIMITS.regions;

export const READ_IMPACT: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const CHANGE_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
};

// For a change to a widget, whose every revision stays.
export const REVISION_IMPACT: Impact = { ...CHANGE_IMPACT, undoable: true };
