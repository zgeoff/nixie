import type { Execute, Run } from '@heynixie/core';

export type LineEnd = 'caller' | 'assistant' | 'stopped';

// one live phone line, as a speech provider hands it to voice
export interface Line {
  id: string;
  from: string;

  // the next thing the caller wants done, or undefined once the line ends
  next: () => Promise<string | undefined>;
  say: (text: string) => void;
  ended: () => LineEnd | undefined;
}

export interface Listener {
  close: () => void;
}

// the port a speech provider fills; only voice calls it
export interface Speech {
  answer: (onLine: (line: Line) => void) => Listener;
  hangUp: (lineID: string, end: LineEnd) => Promise<boolean>;
  dial: (to: string) => Promise<string>;
  close: () => Promise<void>;
}

export interface Call {
  id: string;
  from: string;
  talk: (execute: Execute, signal: AbortSignal) => Promise<CallReport>;
}

export interface CallReport {
  call: string;
  runs: Run[];
  end: LineEnd;
}
