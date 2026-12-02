// The model-grant probe sends only a placeholder credential for an imp broker to replace, so
// OpenRouter refuses it. A person runs it by hand in an imp. The pinned-memory test lives in
// guests/conversation, outside the probe folder, so the folder's listing never holds it.
const impOnlyProbes = new Set(['evals/sdk-contract/model-grant.model-api.test.ts']);

export function listCIProbes(files: readonly string[]): readonly string[] {
  return files.filter(
    (file) =>
      /^evals\/sdk-contract\/[^/]+\.model-api\.test\.ts$/u.test(file) && !impOnlyProbes.has(file),
  );
}
