import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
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

  const pages = collectPages(results, selected);

  // A result that holds the field itself names it better than the items it lists.
  const own = pages
    .flatMap((page) =>
      isRecord(page.value) && Object.hasOwn(page.value, earlier.field)
        ? [{ ...page.input, ...page.value }]
        : [],
    )
    .findLast((item) => matches(item));

  if (own !== undefined) {
    return own[earlier.field];
  }

  const order = selected === undefined ? null : pickListOrder(selected);

  const picked = collectLists(pages).flatMap((items) => {
    const values = items
      .filter((item) => isRecord(item))
      .filter((item) => Object.hasOwn(item, earlier.field) && matches(item))
      .map((item) => item[earlier.field]);

    return match(order)
      .with('best-first', () => values.slice(0, 1))
      .with('best-last', () => values.slice(-1))
      .with(null, () => values)
      .exhaustive();
  });

  const where = JSON.stringify(earlier.where ?? {});

  invariant(picked.length > 0, `no result of ${earlier.from} holds ${earlier.field} for ${where}`);

  invariant(
    picked.every((value) => isDeepStrictEqual(value, picked[0])),
    `the result of ${earlier.from} holds more than one ${earlier.field} for ${where}, and its order does not say which to take, so match one item with where`,
  );

  return picked[0];
}

function collectPages(results: ToolResult[], selected: ToolResult | undefined): ToolResult[] {
  if (selected === undefined) {
    return [];
  }

  const pages = [selected];
  let page = selected;

  for (let index = results.indexOf(selected) - 1; index >= 0; index--) {
    const previous = results[index];
    const value = page.value;

    if (
      !isRecord(value) ||
      !previous ||
      !isRecord(previous.value) ||
      !isNextPage(previous, page) ||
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

// Each input field that asks for the next page, with the field of the page before that gives it.
const CURSORS = [
  ['after', 'next'],
  ['after', 'nextAfter'],
  ['after', 'after'],
  ['afterSeq', 'nextAfterSeq'],
  ['before', 'next'],
  ['beforeSeq', 'nextBeforeSeq'],
  ['cursor', 'cursor'],
] as const;

function isNextPage(previous: ToolResult, page: ToolResult): boolean {
  const ending = isRecord(previous.value) ? previous.value : {};

  // A read of a coding session's notes holds its cursor inside notes.
  if (page.name === 'coding_read') {
    const notes = previous.input['notes'];
    const before = ending['next'];

    return (
      isRecord(notes) &&
      typeof before === 'string' &&
      isDeepStrictEqual({ ...previous.input, notes: { ...notes, before } }, page.input)
    );
  }

  // A Google tool asks for the account of the page before beside its cursor.
  const account = ending['accountID'];
  const isSameAccount = account !== undefined && page.input['accountID'] === account;
  const repeated = isSameAccount ? { ...previous.input, accountID: account } : previous.input;

  const asks = (key: string, cursor: unknown) =>
    (typeof cursor === 'string' || typeof cursor === 'number') &&
    isDeepStrictEqual({ ...repeated, [key]: cursor }, page.input);

  // The list of calls gives no cursor, and goes on from the last call of the page before.
  return (
    CURSORS.some(([key, given]) => asks(key, ending[given])) ||
    (page.name === 'calls_list' &&
      collectLists([previous]).some((items) => {
        const last = items.at(-1);

        return isRecord(last) && asks('before', last['callID']);
      }))
  );
}

// Each list that the pages hold, whole and in page order.
function collectLists(pages: readonly ToolResult[]): readonly (readonly unknown[])[] {
  const lists = new Map<string, unknown[]>();

  for (const page of pages) {
    const held: unknown = Array.isArray(page.value) ? { items: page.value } : page.value;
    const fields = isRecord(held) ? Object.entries(held) : [];

    for (const [key, value] of fields) {
      const items: readonly unknown[] = Array.isArray(value) ? value : [];

      lists.set(key, [...(lists.get(key) ?? []), ...items]);
    }
  }

  return [...lists.values()];
}

// The tools that list the newest item or the best match first.
const BEST_FIRST = new Set([
  'calls_list',
  'coding_list',
  'gmail_search',
  'images_list',
  'mail_list',
  'memory_notices',
  'moments_find',
  'notebook_find',
  'notebook_versions',
  'reminders_list',
  'results_read',
  'rules_list',
  'rules_list_all',
  'screens_list_widgets',
  'skills_notices',
  'tasks_notices',
  'tasks_runs',
  'texts_list',
  'wallet_read',
  'web_search',
]);

// The tools that list the oldest item first, and events by when they start.
const BEST_LAST = new Set([
  'calendar_list_events',
  'google_list_accounts',
  'instructions_versions',
  'moments_read',
  'places_list',
  'proposals_list',
  'screens_list_layouts',
  'tasks_list',
  'triggers_list',
]);

// Where a list holds the item to take, or null when its order does not say. A Drive search with words
// sorts each page of matches by time, which hides which one matches best.
function pickListOrder(result: ToolResult): 'best-first' | 'best-last' | null {
  const input = result.input;

  return match(result.name)
    .with('actions_list', () => (input['newestFirst'] === true ? 'best-first' : 'best-last'))
    .with('coding_read', () => (input['notes'] === undefined ? null : 'best-first'))
    .with('drive_search', () => (input['query'] === undefined ? 'best-first' : null))
    .with('log_read', () =>
      input['newestFirst'] === true || input['query'] !== undefined || input['about'] !== undefined
        ? 'best-first'
        : 'best-last',
    )
    .with('memory_list', () => (input['state'] === 'ending' ? null : 'best-first'))
    .with('memory_recall', () =>
      ['itemIDs', 'topic', 'topics'].some((key) => input[key] !== undefined) ? null : 'best-first',
    )
    .with('notebook_list', () => (input['order'] === 'oldest' ? 'best-last' : 'best-first'))
    .with('screens_read_widget', () => (input['history'] === true ? 'best-last' : null))
    .when(
      (name) => BEST_FIRST.has(name),
      () => 'best-first' as const,
    )
    .when(
      (name) => BEST_LAST.has(name),
      () => 'best-last' as const,
    )
    .otherwise(() => null);
}
