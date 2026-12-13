import type { JSONObject, Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import { codingSourcePrefix } from '../projection/coding-source-prefix';
import { readBinding } from '../session/read-binding';
import { sessionEventSchema } from '../source/session-event-schema';
import { readCodingTask } from '../step/read-coding-task';

const pageSize = 20;
const textLimit = 8000;
const scanLimit = 100;
const invalidCursor = 'Pass next from a notes page as before, or leave before out.';

// An ended task keeps its binding and thread. Never ask the live session for its old notes.
export async function readCodingNotes(
  log: Log,
  adapterID: string,
  taskID: string,
  before: string | undefined,
): Promise<ToolOutcome> {
  const cursor = before === undefined ? undefined : parseCursor(before);

  if (cursor === null) {
    return { status: 'error', message: invalidCursor };
  }

  const task = await readCodingTask(log, adapterID, taskID);

  if (task === null) {
    return { status: 'error', message: `The task ${taskID} is no coding task.` };
  }

  const binding = await readBinding(log.writer.db, taskID);

  if (binding === null || binding.adapter !== adapterID) {
    return { status: 'error', message: `The task ${taskID} has no session to read notes from.` };
  }

  const entries = await readRecords(log, {
    thread: taskID,
    kinds: ['trigger.task_input'],
    order: 'newest',
    afterSequence: 0,
    ...(cursor === undefined ? {} : { beforeSequence: cursor[0] + 1 }),
    limit: scanLimit + 1,
  });

  const notes: JSONObject[] = [];
  let room = textLimit;

  for (const [index, { record }] of entries.entries()) {
    if (index === scanLimit) {
      return { status: 'ok', result: { notes, next: buildCursor(record.sequence, 1) } };
    }

    if (
      record.erasable.status !== 'readable' ||
      record.payload['source'] !== `${codingSourcePrefix}${adapterID}`
    ) {
      continue;
    }

    const event = sessionEventSchema.safeParse(record.erasable.fields['event']);

    if (!event.success || event.data.kind !== 'note' || event.data.session !== binding.sessionID) {
      continue;
    }

    const chars = event.data.text.match(/./gsu) ?? [];
    const part = cursor?.[0] === record.sequence ? cursor[1] : 1;
    const start = (part - 1) * textLimit;

    if (part > 1 && start >= chars.length) {
      return { status: 'error', message: invalidCursor };
    }

    if (notes.length === pageSize || (notes.length > 0 && chars.length > room)) {
      return { status: 'ok', result: { notes, next: buildCursor(record.sequence, 1) } };
    }

    const end = start + textLimit;
    const split = chars.length > textLimit;

    notes.push({
      at: event.data.at,
      label: event.data.label,
      text: chars.slice(start, end).join(''),
      ...(split ? { part } : {}),
    });

    if (end < chars.length) {
      return { status: 'ok', result: { notes, next: buildCursor(record.sequence, part + 1) } };
    }

    room -= chars.length - start;
  }

  return { status: 'ok', result: { notes } };
}

// The cursor points at the next unread record and part. New arrivals never move that boundary.
const cursorSchema = z.tuple([z.int().positive().lt(Number.MAX_SAFE_INTEGER), z.int().positive()]);

function parseCursor(value: string) {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

function buildCursor(sequence: number, part: number): string {
  return Buffer.from(JSON.stringify([sequence, part])).toString('base64url');
}
