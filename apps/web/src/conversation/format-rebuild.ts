import type { RebuildActivity } from './build-activity';

const causes: Readonly<Record<RebuildActivity['reason'], string>> = {
  lost: 'the earlier session could not be resumed',
  forget: 'after a forget',
  persona: 'after a persona change',
  images: 'the earlier session had no room for more images',
};

export function formatRebuild(rebuild: RebuildActivity): string {
  return `session rebuilt from the log · ${causes[rebuild.reason]}`;
}
