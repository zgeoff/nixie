import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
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

  const matches = (item: Readonly<Record<string, unknown>>) =>
    wanted.every(([key, value]) => item[key] === value);

  const results = collectToolResults(body, earlier.from);
  const latest = results.at(-1);

  // A result that holds the field itself names it better than the items it lists. When the latest one
  // is of another item, the call that made the wanted item names it in its input.
  if (isRecord(latest?.value) && Object.hasOwn(latest.value, earlier.field)) {
    const named = matches({ ...latest.input, ...latest.value })
      ? latest
      : results.slice(0, -1).findLast((result) => matches(result.input));

    if (isRecord(named?.value) && Object.hasOwn(named.value, earlier.field)) {
      return named.value[earlier.field];
    }
  }

  const output = latest?.value;
  const lists: readonly unknown[] = isRecord(output) ? Object.values(output) : [output];

  const values = lists
    .flatMap((list): readonly unknown[] => (Array.isArray(list) ? list : []))
    .filter((item) => isRecord(item))
    .filter((item) => Object.hasOwn(item, earlier.field) && matches(item))
    .map((item) => item[earlier.field]);

  const where = JSON.stringify(earlier.where ?? {});

  invariant(values.length > 0, `no result of ${earlier.from} holds ${earlier.field} for ${where}`);

  invariant(
    values.every((value) => isDeepStrictEqual(value, values[0])),
    `the result of ${earlier.from} holds more than one ${earlier.field} for ${where}, so match one item with where`,
  );

  return values[0];
}
