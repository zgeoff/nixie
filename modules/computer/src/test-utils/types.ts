import type { FromGuest, Hello, NixieAnswer } from '@heynixie/computer-wire';

export interface FakeTab {
  readonly tab: string;
  address: string;
  page: number;

  // what was typed into each control of the page
  readonly values: Map<string, string>;
}

export interface Connection {
  readonly hello: Hello;
  readonly push: (message: FromGuest) => void;
  readonly pushScreen: (bytes: Uint8Array) => void;
  isWatching: boolean;
  readonly answers: Map<number, (answer: NixieAnswer) => void>;
}

export interface FakeState {
  // which guest runs, and the number of its next tab
  guest: number;
  firstTab: number | null;
  nextQuestion: number;
  last: Connection | null;
}
