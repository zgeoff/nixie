// The packages under packages/ that take a tag other than feature. Every other package there is a
// feature, so a new feature needs no change here, and a new package can't tag itself core, adapter
// or lib to reach past the feature rules. Add a package here only when the user agrees.
export const reservedTags: Readonly<Record<string, string>> = {
  'packages/api': 'adapter',
  'packages/contract': 'lib',
  'packages/core': 'core',
  'packages/encoder-onnx': 'adapter',
  'packages/events': 'core',
  'packages/model-provider': 'adapter',
  'packages/sandbox': 'lib',
  'packages/sandbox-imp': 'adapter',
  'packages/storage': 'core',
  'packages/store-sqlite': 'adapter',
  'packages/web': 'client',
  'packages/wire': 'lib',
};
