import { field } from '@heynixie/kernel';
import type { ActionResult, LateNotice, Listing } from '@heynixie/kernel';
import { pick } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { formatMessageTime } from '../../loop/time/format-message-time.ts';
import { renderOutsideText } from '../../words/render/render-outside-text.ts';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';
import { resolveUserEdits } from '../../words/translate/resolve-user-edits.ts';
import { GIVEN_UP_TEXT, UNKNOWN_SEND_TEXT } from '../constants.ts';
import { renderUserEdits } from '../render/render-user-edits.ts';
import { resolveToolOutcome } from '../results/resolve-tool-outcome.ts';
import type { PlacedReader, SurfaceParts } from '../types.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';
import type { LateSettledText } from './pick-late-notice-text.ts';
import type { MessageWords } from './types.ts';

export interface LateAnswer {
  readonly operation: string;
  readonly result: ActionResult;
  readonly question?: NonNullable<LateNotice['question']>;
  readonly later?: NonNullable<LateNotice['later']>;
}

export interface LateReader extends PlacedReader {
  // The message that brings the result.
  readonly messageID: string;

  // null once no installed feature has the operation.
  readonly listing: Listing | null;
}

// What a thread reads when an action it started settles after the call returned, with what the user
// changed on its card.
export async function resolveLateWords(
  parts: SurfaceParts,
  late: LateAnswer,
  reader: LateReader,
): Promise<MessageWords> {
  const words = await resolveSettledWords(parts, late, reader);

  const changed = await resolveUserEdits(
    parts.host.words,
    reader.listing?.input ?? {},
    late.result,
    { threadID: null, zone: reader.zone, wired: reader.wired },
  );

  const edits = renderUserEdits(changed, parts.options.ownerName);

  return words.text === null || edits === null
    ? words
    : { ...words, text: `${words.text}\n${edits}` };
}

const PRIVATE_TEXT = 'Its result is private, so this message leaves it out.';

async function resolveSettledWords(
  parts: SurfaceParts,
  late: LateAnswer,
  reader: LateReader,
): Promise<MessageWords> {
  const listing = reader.listing ?? buildGoneListing(late.operation);
  const formatTime = (atMs: number) => formatMessageTime(atMs, reader.zone, parts.host.clock.now());

  const picked = pickLateNoticeText(
    { ...late, toolName: listing.toolName, ownerName: parts.options.ownerName },
    formatTime,
  );

  if (picked.kind === 'wait') {
    return { text: null, messageType: 'outcome' };
  }

  if (picked.kind === 'text' && picked.showsResult !== true) {
    return { text: picked.text, messageType: picked.type };
  }

  const outcome = await resolveToolOutcome(parts, {
    key: `${reader.isForUser === true ? 'the user' : reader.threadID}/result/${reader.messageID}`,
    ...(reader.triesOnce === true ? { maxTries: 1 } : {}),
    listing,
    result: late.result,
    threadID: reader.threadID,
    zone: reader.zone,
    read: (work) => work(reader.wired),
  });

  const carried = pick(outcome, ['shownItems', 'changed']);
  const pictured = outcome.pictures === undefined ? {} : { pictures: outcome.pictures };

  if (picked.kind !== 'settled') {
    const lead = picked.kind === 'text' ? picked.text : `Your call to ${listing.toolName} settled:`;

    return {
      text: `${lead}\n${outcome.text}`,
      messageType: picked.kind === 'text' ? picked.type : 'outcome',
      ...carried,
      ...pictured,
    };
  }

  const approvedAtMs = late.question?.approvedAtMs;

  const actionID = await readActionID(parts, late.result, reader);

  const isPrivate = 'isPrivate' in late.result && late.result.isPrivate;
  const result = isPrivate ? PRIVATE_TEXT : outcome.text;

  const lines = [
    ...renderSettled(parts, picked, {
      actionID,
      tool: listing.toolName,
      isPrivate,
      approval:
        approvedAtMs === undefined
          ? ''
          : ` ${toSentenceStart(parts.options.ownerName)} approved it at ${formatTime(approvedAtMs)}.`,
    }),
    ...(picked.showsResult ? [result] : []),
  ];

  return {
    text: lines.join('\n'),
    messageType: 'outcome',
    ...carried,
    ...(picked.showsResult && !isPrivate ? pictured : {}),
  };
}

// Nothing says any more what the result of an operation that has gone holds, so all of it reads as
// outside text.
function buildGoneListing(operation: string): Listing {
  const outside = z.toJSONSchema(field.outsideText());

  return {
    operation,
    group: { name: operation.slice(0, operation.indexOf('.')), about: null },
    toolName: operation,
    description: '',
    isFromOutside: true,
    input: {},
    output: outside,
    refusal: outside,
    effects: [],
    content: null,
    pins: {},
    keepsResult: true,
  };
}

async function readActionID(
  parts: SurfaceParts,
  result: ActionResult,
  reader: PlacedReader,
): Promise<string | null> {
  if (!('actionID' in result)) {
    return null;
  }

  const shortID = await parts.host.shortIDs.readShortID(
    { type: 'kernel.action', id: result.actionID },
    reader.wired,
  );

  return shortID ?? result.actionID;
}

interface LateCall {
  // By its short ID, which is null for an end that names no action.
  readonly actionID: string | null;
  readonly tool: string;
  readonly isPrivate: boolean;

  // When the user approved the call, as a sentence with a space before it, or nothing.
  readonly approval: string;
}

// How the call ended, then what was said as it failed, fenced as words from outside.
function renderSettled(
  parts: SurfaceParts,
  settled: LateSettledText,
  call: LateCall,
): readonly string[] {
  const name = call.actionID === null ? '' : ` (\`${call.actionID}\`)`;
  const line = renderEnd(`Your call to ${call.tool}${name}`, settled, call);

  if (settled.detail === undefined) {
    return [line];
  }

  return [
    line,
    call.isPrivate ? PRIVATE_TEXT : renderOutsideText(settled.detail, parts.host.newFence()),
  ];
}

function renderEnd(subject: string, settled: LateSettledText, call: LateCall): string {
  if (settled.failure !== undefined) {
    return settled.mayHaveGone === true
      ? `${subject} will not be tried again: ${settled.failure}.${call.approval} ${UNKNOWN_SEND_TEXT}`
      : `${subject} failed: ${settled.failure}.${call.approval}`;
  }

  if (settled.mayHaveGone === true) {
    return `${subject}: ${GIVEN_UP_TEXT}${call.approval} The last try ended with:`;
  }

  return match(settled.status)
    .with('done', () => `${subject} is done.${call.approval}`)
    .with('failed', () => `${subject} failed.${call.approval}`)
    .with('unknown', () => `${subject} got no clear answer.${call.approval}`)
    .exhaustive();
}
