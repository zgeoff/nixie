import { formatMessageTime } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { ActionResult, LateNotice, Listing } from '@heynixie/kernel';
import { z } from 'zod';
import { pickLateNoticeText } from '../../loop/pick-late-notice-text.ts';
import type { LateSettledText } from '../../loop/pick-late-notice-text.ts';
import { UNKNOWN_SEND_TEXT } from '../constants.ts';
import { renderOutsideText } from '../render/render-outside-text.ts';
import { resolveToolOutcome } from '../resolve-tool-outcome.ts';
import type { MessageWordingOptions, MessageWords } from './types.ts';

export interface LateAnswer {
  readonly operation: string;
  readonly result: ActionResult;
  readonly question?: NonNullable<LateNotice['question']>;
  readonly later?: NonNullable<LateNotice['later']>;
}

export interface LateReader {
  readonly threadID: string;

  // null once no installed feature has the operation.
  readonly listing: Listing | null;
}

const PRIVATE_TEXT = 'Its result is private, so this message leaves it out.';

// What a thread reads when an action it started settles after the call returned.
export async function resolveLateWords(
  options: MessageWordingOptions,
  late: LateAnswer,
  reader: LateReader,
): Promise<MessageWords> {
  const listing = reader.listing ?? buildGoneListing(late.operation);

  const formatTime = (atMs: number) =>
    formatMessageTime(atMs, options.surface.zone(), options.nowMs());

  const picked = pickLateNoticeText({ ...late, toolName: listing.toolName }, formatTime);

  if (picked.kind === 'wait') {
    return { text: null, messageType: 'outcome' };
  }

  if (picked.kind === 'text') {
    return { text: picked.text, messageType: picked.type };
  }

  const outcome = await resolveToolOutcome(listing, late.result, options.surface, {
    threadID: reader.threadID,
  });

  const marks = outcome.marks === undefined ? {} : { marks: outcome.marks };

  if (picked.kind === 'result') {
    return {
      text: `Your call to ${late.operation} settled:\n${outcome.text}`,
      messageType: 'outcome',
      ...marks,
    };
  }

  const approvedAtMs = late.question?.approvedAtMs;

  const actionID = await readActionID(options, late.result);

  const isPrivate = 'isPrivate' in late.result && late.result.isPrivate;
  const result = isPrivate ? PRIVATE_TEXT : (renderSent(late.result) ?? outcome.text);

  const lines = [
    renderSettledLine(picked, { actionID, tool: listing.toolName }),
    ...(approvedAtMs === undefined
      ? []
      : [`Approved by ${options.ownerName}, ${formatTime(approvedAtMs)}.`]),
    ...renderFailure(picked, { actionID, tool: listing.toolName, isPrivate }),
    ...(picked.showsResult ? [result] : []),
  ];

  return { text: lines.join('\n'), messageType: 'outcome', ...marks };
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
  options: MessageWordingOptions,
  result: ActionResult,
): Promise<string | null> {
  if (!('actionID' in result)) {
    return null;
  }

  const shortID = await options.surface.shortIDs.readShortID({
    type: 'kernel.action',
    id: result.actionID,
  });

  return shortID ?? result.actionID;
}

// What a send returned, when its operation made no result of its own from it. No schema describes it,
// so all of it reads as outside text.
function renderSent(result: ActionResult): string | null {
  return result.kind === 'sent' && result.outcome.kind === 'done' && result.outcome.sent !== null
    ? renderOutsideText(JSON.stringify(result.outcome.sent))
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

  return [line, call.isPrivate ? PRIVATE_TEXT : renderOutsideText(settled.detail)];
}
