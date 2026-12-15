import type { Execute, Run } from '@heynixie/core';

export type LineEnd = 'caller' | 'assistant' | 'stopped';

// one live phone line, as a speech provider hands it to voice
export interface Line {
  id: string;

  // the next thing the caller wants done, or undefined once the line ends
  next: () => Promise<string | undefined>;
  say: (text: string) => void;
  ended: () => LineEnd | undefined;
}

export interface Listener {
  close: () => void;
}

// the call listener the distribution opens; closing it waits for every call to finish
export interface CallListener {
  close: () => Promise<void>;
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
  talk: (execute: Execute, signal: AbortSignal) => Promise<CallReport>;
}

export interface CallReport {
  call: string;
  runs: Run[];
  end: LineEnd;
}
