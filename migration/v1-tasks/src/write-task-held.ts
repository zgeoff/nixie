import type { ConversionResult, ConversionSession } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';

export type TaskHeld =
  | { readonly kind: 'held' }

  // The task, or the card that would start it, is still free to go, so the import can't go on.
  | { readonly kind: 'loose'; readonly detail: string };

// Keeps a task that the import can't hold to all that v1 held it to from working by itself. One that was
// made is paused. The card for one that waits for the owner's yes is declined, because approving it would
// make a task that nothing pauses.
export async function writeTaskHeld(
  session: ConversionSession,
  created: ConversionResult,
): Promise<TaskHeld> {
  if (created.kind === 'asked') {
    return writeCardDeclined(session, created.questionShortID);
  }

  if (created.kind !== 'done') {
    return { kind: 'held' };
  }

  const taskID = isRecord(created.value) ? created.value['taskID'] : undefined;

  const paused = await session.act('owner', 'kernel.pause', {
    only: { type: 'tasks.task', id: taskID },
  });

  return paused.kind === 'done' ? { kind: 'held' } : { kind: 'loose', detail: toDetail(paused) };
}

async function writeCardDeclined(session: ConversionSession, shortID: string): Promise<TaskHeld> {
  const listed = await session.act('owner', 'kernel.questions', { state: 'open' });

  const questions: unknown = listed.kind === 'done' ? listed.value : [];

  const question = Array.isArray(questions)
    ? questions.filter((one) => isRecord(one)).find((one) => one['shortID'] === shortID)
    : undefined;

  if (question === undefined) {
    return { kind: 'loose', detail: `its card ${shortID} isn't among the open ones` };
  }

  const description = question['description'];

  const answered = await session.act('owner', 'kernel.answer', {
    questionID: question['id'],
    choice: 'reject',
    seenDescriptionVersion: isRecord(description) ? (description['version'] ?? null) : null,
  });

  const isDeclined =
    answered.kind === 'done' && isRecord(answered.value) && answered.value['kind'] === 'answered';

  return isDeclined ? { kind: 'held' } : { kind: 'loose', detail: toDetail(answered) };
}

function toDetail(result: ConversionResult): string {
  return JSON.stringify(result);
}
