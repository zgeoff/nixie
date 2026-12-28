import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { ToolResult } from './collect-tool-results.ts';
import { earlierResultSchema } from './control-routes.ts';
import type { controlRoutes } from './control-routes.ts';
import { getUserMessageID } from './get-user-message-id.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type CallScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['toolCalls']>;

// Stands for the ID of the user's newest message.
const MESSAGE_MARK = '$message';

// Each call in order, with the values that an earlier result holds filled in when the model asks.
// The model reads the user's newest message from the log first when a call names it.
export function buildCallReplies(script: CallScript): ScriptedReply[] {
  const calls = script.calls.map((call) => ({
    toolUse: {
      name: call.name,
      input: (body: ScriptedBody) => buildInput(body, call.input),
    },
  }));

  if (!JSON.stringify(script.calls).includes(`"${MESSAGE_MARK}"`)) {
    return calls;
  }

  const read = { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 };

  return [{ toolUse: { name: 'log_read', input: read } }, ...calls];
}

function buildInput(body: ScriptedBody, input: Readonly<Record<string, unknown>>) {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, resolveValue(body, value)]),
  );
}

function resolveValue(body: ScriptedBody, value: unknown): unknown {
  if (value === MESSAGE_MARK) {
    return getUserMessageID(body);
  }

  const earlier = earlierResultSchema.safeParse(value).data;

  if (earlier !== undefined) {
    return getEarlierField(body, earlier);
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveValue(body, item));
  }

  return isRecord(value) ? buildInput(body, value) : value;
}

type EarlierResult = z.output<typeof earlierResultSchema>;

// The call input can identify a result, but only the result can supply the field.
function getEarlierField(body: ScriptedBody, earlier: EarlierResult): unknown {
  const wanted = Object.entries(earlier.where ?? {});
  const results = collectToolResults(body, earlier.from);
  const latest = results.at(-1);
  const output = latest?.value;

  const matches = (item: Readonly<Record<string, unknown>>) =>
    wanted.every(([key, value]) => item[key] === value);

  let selected = latest;

  if (
    latest &&
    isRecord(output) &&
    Object.hasOwn(output, earlier.field) &&
    !matches({ ...latest.input, ...output })
  ) {
    selected = results.findLast((result) => matches(result.input)) ?? latest;
  }

  const items = collectPages(results, selected).flatMap((result) =>
    listItems(result, earlier.field),
  );

  const records = items.filter((item) => isRecord(item));

  const matchesField = (item: Readonly<Record<string, unknown>>) =>
    Object.hasOwn(item, earlier.field) && matches(item);

  const found =
    selected && isNewestFirst(selected)
      ? records.find((item) => matchesField(item))
      : records.findLast((item) => matchesField(item));

  invariant(
    found !== undefined,
    `no result of ${earlier.from} holds ${earlier.field} for ${JSON.stringify(earlier.where ?? {})}`,
  );

  return found[earlier.field];
}

function collectPages(results: ToolResult[], selected: ToolResult | undefined): ToolResult[] {
  if (selected === undefined) {
    return [];
  }

  const pages = [selected];
  let page = selected;

  for (let index = results.indexOf(selected) - 1; index >= 0; index--) {
    const previous = results[index];
    const after = page.input['after'];
    const value = page.value;

    if (
      !isRecord(value) ||
      (typeof after !== 'string' && typeof after !== 'number') ||
      !previous ||
      !isRecord(previous.value) ||
      previous.value['next'] !== after ||
      !isDeepStrictEqual({ ...previous.input, after }, page.input) ||
      !Object.entries(previous.value).some(
        ([key, items]) => Array.isArray(items) && Array.isArray(value[key]),
      )
    ) {
      break;
    }

    pages.unshift(previous);

    page = previous;
  }

  return pages;
}

function listItems(result: ToolResult, field: string): readonly unknown[] {
  if (Array.isArray(result.value)) {
    return result.value;
  }

  const value = result.value;

  if (!isRecord(value)) {
    return [];
  }

  const listed = Object.values(value).flatMap((held): unknown[] =>
    Array.isArray(held) ? held : [],
  );

  return Object.hasOwn(value, field) ? [...listed, { ...result.input, ...value }] : listed;
}

const NEWEST_FIRST = new Set([
  'calls_list',
  'coding_list',
  'gmail_search',
  'images_list',
  'mail_list',
  'memory_notices',
  'notebook_versions',
  'reminders_list',
  'results_read',
  'skills_notices',
  'tasks_notices',
  'tasks_runs',
  'texts_list',
]);

function isNewestFirst(result: ToolResult): boolean {
  if (result.name === 'notebook_list') {
    return result.input['order'] !== 'oldest';
  }

  if (result.name === 'log_read') {
    return result.input['newestFirst'] === true || result.input['query'] !== undefined;
  }

  if (result.name === 'moments_find') {
    const query = result.input['query'];

    return typeof query !== 'string' || query.trim() === '';
  }

  return NEWEST_FIRST.has(result.name);
}
