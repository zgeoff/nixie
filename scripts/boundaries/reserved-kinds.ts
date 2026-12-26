import type { PackageKind } from './types.ts';

// The packages of a kind other than their folder's. Every other package under modules/ is a
// feature, so a new feature needs no change here. A core package also needs its place in the zones
// of .oxlintrc.json, which decide what it may import.
export const reservedKinds: Readonly<Record<string, PackageKind>> = {
  'apps/web': 'client',
  'modules/agent': 'core',
  'modules/devices': 'core',
  'modules/events': 'core',
  'modules/files': 'core',
  'modules/http-surface': 'core',
  'modules/kernel': 'core',
  'modules/sandboxes': 'core',
  'modules/search': 'core',
  'modules/secrets': 'core',
  'modules/settings': 'core',
  'modules/storage': 'core',
  'modules/threads': 'core',
  'modules/timers': 'core',
  'modules/tool-surface': 'core',
  'modules/versions': 'core',
};
