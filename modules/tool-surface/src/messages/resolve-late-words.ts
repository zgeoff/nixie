import { formatMessageTime, renderOutsideText } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { ActionResult, LateNotice, Listing } from '@heynixie/kernel';
import { pick } from '@zgeoff/std';
import { z } from 'zod';
import { UNKNOWN_SEND_TEXT } from '../constants.ts';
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

  const edits = renderUserEdits(late.result);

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
  const picked = pickLateNoticeText({ ...late, toolName: listing.toolName }, formatTime);

  if (picked.kind === 'wait') {
    return { text: null, messageType: 'outcome' };
  }

  if (picked.kind === 'text') {
    return { text: picked.text, messageType: picked.type };
  }

  const worded = await resolveToolOutcome(parts, {
    key: `${reader.isForUser === true ? 'the user' : reader.threadID}/result/${reader.messageID}`,
    ...(reader.isForUser === true ? { maxTries: 1 } : {}),
    listing,
    result: late.result,
    threadID: reader.threadID,
    zone: reader.zone,
    read: (work) => work(reader.wired),
  });

  const outcome = worded.outcome;
  const namedFiles = worded.namedFiles;
  const carried = pick(outcome, ['shownItems', 'changed']);
  const pictured = outcome.pictures === undefined ? {} : { pictures: outcome.pictures };
  const named = namedFiles.length === 0 ? {} : { named: namedFiles };

  if (picked.kind === 'result') {
    return {
      text: `Your call to ${listing.toolName} settled:\n${outcome.text}`,
      messageType: 'outcome',
      ...carried,
      ...pictured,
      ...named,
    };
  }

  const approvedAtMs = late.question?.approvedAtMs;

  const actionID = await readActionID(parts, late.result, reader);

  const isPrivate = 'isPrivate' in late.result && late.result.isPrivate;
  const result = isPrivate ? PRIVATE_TEXT : (renderSent(parts, late.result) ?? outcome.text);

  const lines = [
    renderSettledLine(picked, { actionID, tool: listing.toolName }),
    ...(approvedAtMs === undefined
      ? []
      : [`Approved by ${parts.options.ownerName}, ${formatTime(approvedAtMs)}.`]),
    ...renderFailure(parts, picked, { actionID, tool: listing.toolName, isPrivate }),
    ...(picked.showsResult ? [result] : []),
  ];

  return {
    text: lines.join('\n'),
    messageType: 'outcome',
    ...carried,
    ...(picked.showsResult && !isPrivate ? { ...pictured, ...named } : {}),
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

// What a send returned, when its operation made no result of its own from it. No schema describes it,
// so all of it reads as outside text.
function renderSent(parts: SurfaceParts, result: ActionResult): string | null {
  return result.kind === 'sent' && result.outcome.kind === 'done' && result.outcome.sent !== null
    ? renderOutsideText(JSON.stringify(result.outcome.sent), parts.host.newFence())
    : null;
}

interface LateCall {
  // By its short ID, which is null for an end that names no action.
  readonly actionID: string | null;
  readonly tool: string;
}

function renderSettledLine(settled: LateSettledText, call: LateCall): string {
  const reason = settled.failure?.reason;

  const facts = {
    ...(call.actionID === null ? {} : { actionID: call.actionID }),
    tool: call.tool,
    status: settled.status,
    ...(reason === undefined ? {} : { reason }),
  };

  return `An action settled: ${JSON.stringify(facts)}`;
}

// v1's line for a failed call, then what was said as it failed, fenced as words from outside.
function renderFailure(
  parts: SurfaceParts,
  settled: LateSettledText,
  call: LateCall & { readonly isPrivate: boolean },
): readonly string[] {
  if (settled.failure === undefined) {
    return [];
  }

  const name = call.actionID === null ? '' : ` (\`${call.actionID}\`)`;

  const line =
    settled.mayHaveGone === true
      ? `The call \`${call.tool}\`${name} will not be tried again: ${settled.failure.sentence}. ${UNKNOWN_SEND_TEXT}`
      : `The call \`${call.tool}\`${name} failed: ${settled.failure.sentence}.`;

  if (settled.detail === undefined) {
    return [line];
  }

  return [
    line,
    call.isPrivate ? PRIVATE_TEXT : renderOutsideText(settled.detail, parts.host.newFence()),
  ];
}
