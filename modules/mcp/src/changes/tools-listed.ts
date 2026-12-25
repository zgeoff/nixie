import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { renderToolNames } from './render-tool-names.ts';
import { toolNamesSchema } from './tool-names-schema.ts';

// Tells the user what a server changed. Only their own view shows it.
export const toolsListed = threads.messages.type({
  isForUser: true,
  pickShownAs: () => 'events',
  value: z.object({
    server: z.string(),
    added: toolNamesSchema,
    changed: toolNamesSchema,
    gone: toolNamesSchema,
  }),
  formatWords: (shown) => {
    const parts = [
      ...renderToolNames('New', shown.added),
      ...renderToolNames('Changed', shown.changed),
      ...renderToolNames('Gone', shown.gone),
    ];

    return `The tools of ${shown.server} changed. ${parts.join(' ')}`;
  },
});
