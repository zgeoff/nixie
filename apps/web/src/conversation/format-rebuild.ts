import type { RebuildActivity } from './build-activity';

const causes: Readonly<Record<NonNullable<RebuildActivity['reason']>, string>> = {
  lost: 'the earlier session could not be resumed',
  forget: 'after a forget',
  persona: 'after a persona change',
  images: 'the earlier session had no room for more images',
  overflow: 'the request overflowed the model window',
};

export function formatRebuild(rebuild: RebuildActivity): string {
  return rebuild.reason === null
    ? 'session rebuilt from the log'
    : `session rebuilt from the log · ${causes[rebuild.reason]}`;
}
