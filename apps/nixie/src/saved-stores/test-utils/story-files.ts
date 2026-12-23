import type { SaveOptions } from '@heynixie/files';

interface StoryFile {
  readonly mediaType: string;
  readonly text: string;
  readonly options: SaveOptions;
}

// By name. Each optional part of a save is in one entry and not in another.
export const STORY_FILES: ReadonlyMap<string, StoryFile> = new Map<string, StoryFile>([
  ['seeds.csv', { mediaType: 'text/csv', text: 'beans,4', options: { copies: [] } }],
  [
    'plan.txt',
    { mediaType: 'text/plain', text: 'Beans by the wall', options: { copies: [], isShared: true } },
  ],
  [
    'draft.txt',
    { mediaType: 'text/plain', text: 'Peas or beans', options: { copies: [], isListed: false } },
  ],
]);
