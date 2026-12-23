import type { JsonValue } from '@heynixie/kernel';
import type { OpenQuestion } from './read-story-question.ts';
import type { StoryNixie } from './types.ts';

// Answers a question as the user who just read it.
export function writeStoryAnswer(
  nixie: Pick<StoryNixie, 'act'>,
  question: Pick<OpenQuestion, 'id' | 'description'>,
  answer: Readonly<Record<string, JsonValue>>,
): Promise<JsonValue> {
  return nixie.act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    ...answer,
  });
}
