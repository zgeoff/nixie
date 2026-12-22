import { formatMessageTime } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { ActionResult, LateNotice, Listing } from '@heynixie/kernel';
import { z } from 'zod';
import { pickLateNoticeText } from '../../loop/pick-late-notice-text.ts';
import { resolveToolOutcome } from '../resolve-tool-outcome.ts';
import type { MessageWordingOptions, MessageWords } from './types.ts';

export interface LateAnswer {
  readonly operation: string;
  readonly result: ActionResult;
  readonly hasSend?: boolean;
  readonly later?: NonNullable<LateNotice['later']>;
}

export interface LateReader {
  readonly threadID: string;

  // null once no installed feature has the operation.
  readonly listing: Listing | null;
}

// What a thread reads when an action it started settles after the call returned.
export async function resolveLateWords(
  options: MessageWordingOptions,
  late: LateAnswer,
  reader: LateReader,
): Promise<Pick<MessageWords, 'text' | 'marks'>> {
  const settled = { result: late.result, hasSend: late.hasSend === true };
  const notice = late.later === undefined ? settled : { ...settled, later: late.later };

  const picked = pickLateNoticeText(late.operation, notice, {
    ownerName: options.ownerName,
    formatTime: (atMs) => formatMessageTime(atMs, options.surface.zone(), options.nowMs()),
  });

  if (picked.kind !== 'result') {
    return { text: picked.kind === 'text' ? picked.text : null };
  }

  const listing = reader.listing ?? buildGoneListing(late.operation);

  const outcome = await resolveToolOutcome(listing, late.result, options.surface, {
    threadID: reader.threadID,
  });

  const call = `Your call to ${late.operation} settled`;

  return {
    text: outcome.isPrivate
      ? `${call}. Its result is private, so this message leaves it out.`
      : `${call}:\n${outcome.text}`,
    ...(outcome.marks === undefined ? {} : { marks: outcome.marks }),
  };
}

// Nothing says any more what the result of an operation that has gone holds, so all of it reads as
// outside text.
function buildGoneListing(operation: string): Listing {
  const outside = z.toJSONSchema(field.outsideText());

  return {
    operation,
    toolName: operation,
    description: '',
    input: {},
    output: outside,
    refusal: outside,
    effects: [],
    content: null,
    keepsResult: true,
  };
}
