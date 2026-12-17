import { join } from 'node:path';
import { pickTagRules } from './pick-tag-rules.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';
import { renderPackageMap } from './render-package-map.ts';
import { replaceGeneratedBlock } from './replace-generated-block.ts';

export const codeLayoutPath = 'docs/architecture/code-layout.md';

export interface PackageMapDoc {
  // the code layout doc as it stands
  readonly current: string;

  // the doc with the package map rendered from the packages, or null when it lacks a marker
  readonly expected: string | null;
}

// The code layout doc and what it holds once its package map matches the packages and tag rules.
export async function readPackageMap(root: string): Promise<PackageMapDoc> {
  const [packages, turboText, current] = await Promise.all([
    readWorkspacePackages(root),
    Bun.file(join(root, 'turbo.json')).text(),
    Bun.file(join(root, codeLayoutPath)).text(),
  ]);

  const map = renderPackageMap(packages, pickTagRules(Bun.JSONC.parse(turboText)));
  const withPackages = replaceGeneratedBlock(current, 'packages', map.packages);

  return {
    current,
    expected: withPackages === null ? null : replaceGeneratedBlock(withPackages, 'tags', map.tags),
  };
}
