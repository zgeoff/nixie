import type { OutcomeImageSize } from '@heynixie/actions';
import { readOutcomeImageSizes, readOutcomeReply } from '@heynixie/actions';
import type { JSONObject, LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ApprovedReply } from '@heynixie/tools/run';
import type { ActionResultBlock } from './render-action-result';
import { renderActionResult } from './render-action-result';

type ActionContext = Pick<TasksContext, 'log'>;

// The result that an action's outcome reports, or null for any other record. The step's reply takes
// the place of what a call's result record kept, and a connector's result sits on the outcome. A
// result whose images stay out renders their markers and reads none of their bytes.
export async function readActionResult(
  context: ActionContext,
  record: LogRecord,
  reply: ApprovedReply | null,
  options: { readonly isImageLeftOut?: boolean; readonly maxChars?: number } = {},
): Promise<ActionResultBlock | null> {
  const isImageLeftOut = options.isImageLeftOut ?? false;
  const maxChars = options.maxChars;

  const source = await readActionSource(context, record);

  if (source === null) {
    return null;
  }

  if (source.kind === 'tool') {
    const shown = isImageLeftOut ? toUnreadReply(reply) : reply;

    return renderActionResult(source.record, shown, undefined, maxChars);
  }

  if (!isImageLeftOut) {
    const outcomeReply = await readOutcomeReply(context.log, record);

    return renderActionResult(record, outcomeReply, undefined, maxChars);
  }

  const sizes = await readOutcomeImageSizes(context.log, record);

  const result = record.erasable.status === 'readable' ? record.erasable.fields['result'] : null;

  return renderActionResult(record, toSizedReply(result, sizes), undefined, maxChars);
}

// The type and the count of bytes of each image an outcome's result shows, read from the reply the
// step holds or from the sizes of the outcome's attachments, so no image is read or encoded first.
export async function readActionImageSizes(
  context: ActionContext,
  record: LogRecord,
  reply: ApprovedReply | null,
): Promise<readonly OutcomeImageSize[]> {
  const source = await readActionSource(context, record);

  if (source === null) {
    return [];
  }

  if (source.kind === 'connector') {
    return readOutcomeImageSizes(context.log, record);
  }

  const kept = source.record.erasable.status === 'readable' ? reply : null;

  return (kept?.images ?? []).map((image) => ({
    mediaType: image.mediaType,
    bytes: image.bytes.length,
  }));
}

type ActionSource = { kind: 'tool'; record: LogRecord } | { kind: 'connector' };

async function readActionSource(
  context: ActionContext,
  record: LogRecord,
): Promise<ActionSource | null> {
  if (record.kind !== 'action.outcome') {
    return null;
  }

  const sequence = record.payload['resultSequence'];

  if (typeof sequence !== 'number') {
    return hasConnectorResult(record) ? { kind: 'connector' } : null;
  }

  const [entry] = await readRecords(context.log, { afterSequence: sequence - 1, limit: 1 });

  return entry?.record.kind === 'tool_result' && entry.record.sequence === sequence
    ? { kind: 'tool', record: entry.record }
    : null;
}

// A failed outcome's message already shows in its own line, so only a done outcome's result shows.
// A forgotten result still shows, as forgotten.
function hasConnectorResult(record: LogRecord): boolean {
  if (record.payload['status'] !== 'done') {
    return false;
  }

  return record.erasable.status === 'readable'
    ? 'result' in record.erasable.fields
    : record.erasable.status !== 'none';
}

const unread = new Uint8Array(0);

// the reply with each image's place kept and none of its bytes
function toUnreadReply(reply: ApprovedReply | null): ApprovedReply | null {
  return reply === null
    ? null
    : { ...reply, images: reply.images.map((image) => ({ ...image, bytes: unread })) };
}

function toSizedReply(result: unknown, sizes: readonly OutcomeImageSize[]): ApprovedReply | null {
  return isResultObject(result) && sizes.length > 0
    ? { result, images: sizes.map((size) => ({ mediaType: size.mediaType, bytes: unread })) }
    : null;
}

function isResultObject(value: unknown): value is JSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
