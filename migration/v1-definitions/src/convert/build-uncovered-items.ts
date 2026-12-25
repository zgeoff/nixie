import type { ConversionItem } from '@heynixie/v1-import/extension';

// The tools that a skill covered in v1 and this release doesn't have, for the import's report.
export function buildUncoveredItems(
  name: string,
  tools: readonly string[],
): readonly ConversionItem[] {
  return tools.map((tool) => ({
    what: `skill ${name} covered tool ${tool}`,
    detail: 'this release has no tool for it, so the skill shows before no call of it',
  }));
}
