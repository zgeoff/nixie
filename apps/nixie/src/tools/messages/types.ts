import type { ThreadMessage } from '@heynixie/agent';
import type { ShownFile, ToolSurfaceOptions } from '../types.ts';

export interface MessageWordingOptions {
  readonly surface: ToolSurfaceOptions;

  // The user's configured name.
  readonly ownerName: string;
  readonly nowMs: () => number;
}

export type MessageWords = Pick<ThreadMessage, 'text' | 'messageType' | 'marks'>;

// A file a message holds, under the short ID the model opens it by.
export interface MessageFile extends ShownFile {
  readonly shortID: string;
}
