import type { DeskAnswer, DeskModel } from './build-desk.ts';

// Answers each transcript the script knows by its last line, and says ok to any other.
export function buildScript(answers: Readonly<Record<string, DeskAnswer>>): DeskModel {
  return (transcript) => Promise.resolve(answers[transcript.at(-1) ?? ''] ?? { text: 'ok' });
}
