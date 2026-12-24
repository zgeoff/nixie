import { z } from 'zod';

const answerIDs = z.array(z.string());

// The kept answers a suggestion counts, oldest first, as its row holds them.
export function parseAnswerIDs(stored: string): readonly string[] {
  return answerIDs.parse(JSON.parse(stored));
}
