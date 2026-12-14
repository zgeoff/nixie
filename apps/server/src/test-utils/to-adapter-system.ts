const systemOverrides: Readonly<Record<string, string>> = {
  'spend-model-gateway': 'model-gateway',
};

// The outside service an adapter reaches: the last segment of its folder name
// `<interface>-<system>`, such as `github` from `definitions-repo-github`.
export function toAdapterSystem(folder: string): string {
  return systemOverrides[folder] ?? folder.split('-').at(-1) ?? folder;
}
