// The packages that take a tag other than their folder's. Every other package under modules/ is a
// feature, so a new feature needs no change here, and a new module can't tag itself core to reach
// past the feature rules. Add a package here only when the user agrees.
export const reservedTags: Readonly<Record<string, string>> = {
  'apps/web': 'client',
  'modules/agent': 'core',
  'modules/events': 'core',
  'modules/files': 'core',
  'modules/kernel': 'core',
  'modules/search': 'core',
  'modules/scheduling': 'core',
  'modules/model-loop': 'core',
  'modules/secrets': 'core',
  'modules/settings': 'core',
  'modules/storage': 'core',
  'modules/threads': 'core',
  'modules/versions': 'core',
  'modules/wakes': 'core',
};
