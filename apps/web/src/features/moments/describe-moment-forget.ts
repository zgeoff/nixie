import { toSettledResult } from '@zgeoff/std';
import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { ACTION_SUBJECT_TYPE, MESSAGE_SUBJECT_TYPE, MOMENT_SUBJECT_TYPE } from './constants.ts';
import { formatDay } from './format-day.ts';
import { pickRefusalKind } from './pick-refusal-kind.ts';
import { readMomentWords } from './read-moment-words.ts';
import type { MomentRead } from './types.ts';

// What a forget means for the moments. One of a message or a tool use leaves a gap in each moment that
// has it, and one of a moment leaves its conversation.
export async function describeMomentForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'moments'> | null> {
  if (subject.type === MOMENT_SUBJECT_TYPE) {
    return describeWholeMoment(subject.id, read);
  }

  if (subject.type !== MESSAGE_SUBJECT_TYPE && subject.type !== ACTION_SUBJECT_TYPE) {
    return null;
  }

  const holding = await read('moments.list-holding', { subject });

  const count = holding.momentIDs.length;

  if (count === 0) {
    return null;
  }

  const sentence =
    count === 1
      ? 'It is part of 1 moment, which keeps its place and loses these words.'
      : `It is part of ${String(count)} moments. Each keeps its place and loses these words.`;

  return { lines: [{ sentence, items: [] }] };
}

async function describeWholeMoment(
  momentID: string,
  read: ReadAct,
): Promise<ForgetDescription<'moments'>> {
  const words = await toSettledResult(readMomentWords(momentID, read));

  if (words.status === 'fulfilled') {
    return buildDescription(momentID, words.value);
  }

  if (pickRefusalKind(words.reason) !== 'damaged') {
    throw words.reason;
  }

  return {
    lines: [
      {
        sentence:
          'nixie cannot read this moment, so it cannot show what goes. The conversation stays.',
        items: [],
      },
    ],

    // nixie forgets a damaged moment at any version
    forget: { operation: 'moments.forget', input: { momentID, version: 1 } },
  };
}

function buildDescription(momentID: string, moment: MomentRead): ForgetDescription<'moments'> {
  const links = moment.items.length;
  const records = moment.recordCount;

  const items = [
    `The title: ${moment.title}`,
    ...(moment.note === null ? [] : [`Your note: ${moment.note.text}`]),
    ...moment.reflections.map(
      (one) => `The reflection by ${one.model}, ${formatDay(one.atMs)}: ${one.text}`,
    ),
    ...(links === 0 ? [] : [`Its ${String(links)} ${links === 1 ? 'link' : 'links'} to memory`]),
  ];

  return {
    lines: [
      { sentence: 'It takes every version of these:', items },
      {
        sentence: `The ${String(records)} ${records === 1 ? 'record' : 'records'} of the conversation stay, and so does a message that quotes this moment. Forget each one from the conversation.`,
        items: [],
      },
    ],
    forget: { operation: 'moments.forget', input: { momentID, version: moment.version } },
  };
}
