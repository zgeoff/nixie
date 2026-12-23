import type { SaveOptions } from '@heynixie/files';
import { STORY_MARK } from './constants.ts';

interface StoryFile {
  readonly mediaType: string;
  readonly text: string;
  readonly options: SaveOptions;
}

// By name. No action carries a text, so each one holds the story's mark itself. Each optional part of
// a save is in one entry and not in another.
export const STORY_FILES: ReadonlyMap<string, StoryFile> = new Map<string, StoryFile>([
  ['seeds.csv', { mediaType: 'text/csv', text: `${STORY_MARK} beans,4`, options: { copies: [] } }],
  [
    'plan.txt',
    {
      mediaType: 'text/plain',
      text: `${STORY_MARK} Beans by the wall`,
      options: { copies: [], isShared: true },
    },
  ],
  [
    'draft.txt',
    {
      mediaType: 'text/plain',
      text: `${STORY_MARK} Peas or beans`,
      options: { copies: [], isListed: false },
    },
  ],
]);
