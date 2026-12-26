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
export function buildCallReplies(
  script: CallScript,
  match: Pick<ScriptedReply, 'when'> = {},
): ScriptedReply[] {
  const calls = script.calls.map((call) => ({
    toolUse: {
      name: call.name,
      input: (body: ScriptedBody) => buildInput(body, call.input),
    },
    ...match,
  }));

  if (!JSON.stringify(script.calls).includes(`"${MESSAGE_MARK}"`)) {
    return calls;
  }

  const read = { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 };

  return [{ toolUse: { name: 'log_read', input: read }, ...match }, ...calls];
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

// The newest item that matches: an item of a result that is a list or holds one, or else a call's
// input with its result.
function getEarlierField(body: ScriptedBody, earlier: EarlierResult): unknown {
  const items = collectToolResults(body, earlier.from).flatMap((result) => listItems(result));
  const wanted = Object.entries(earlier.where ?? {});

  const found = items
    .filter((item) => isRecord(item))
    .findLast(
      (item) =>
        item[earlier.field] !== undefined && wanted.every(([key, value]) => item[key] === value),
    );

  invariant(
    found !== undefined,
    `no result of ${earlier.from} holds ${earlier.field} for ${JSON.stringify(earlier.where ?? {})}`,
  );

  return found[earlier.field];
}

function listItems(result: ToolResult): readonly unknown[] {
  if (Array.isArray(result.value)) {
    return result.value;
  }

  const value = isRecord(result.value) ? result.value : {};

  const listed = Object.values(value).flatMap((held): unknown[] =>
    Array.isArray(held) ? held : [],
  );

  return [...listed, { ...result.input, ...value }];
}
