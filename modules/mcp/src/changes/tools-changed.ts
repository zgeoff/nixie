import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { renderToolNames } from './render-tool-names.ts';
import { toolNamesSchema } from './tool-names-schema.ts';

// Tells a thread that may use a tool that the server changed it. The thread already hears which tools
// came and went.
export const toolsChanged = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ server: z.string(), changed: toolNamesSchema }),
  formatWords: (shown) => {
    const names = renderToolNames('Changed', shown.changed).join(' ');

    return `${shown.server} changed what these tools do or take. Your tools hold the new forms. ${names}`;
  },
});
