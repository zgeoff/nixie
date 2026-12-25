import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import { earlierResultSchema } from './control-routes.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type CallScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['calls']>;

// Each call in order, with a search before the first use of each tool, as a real model has to make
// for a tool that no transcript holds.
export function buildCallReplies(calls: CallScript): ScriptedReply[] {
  return calls.steps.flatMap((step, index): ScriptedReply[] => {
    const isFirst = calls.steps.findIndex((other) => other.tool === step.tool) === index;

    const call = {
      toolUse: {
        name: step.tool,
        input: (body: ScriptedBody) => buildInput(body, step.input),
      },
    };

    return isFirst
      ? [{ toolUse: { name: 'tool_search', input: { query: step.tool } } }, call]
      : [call];
  });
}

function buildInput(body: ScriptedBody, input: Readonly<Record<string, unknown>>) {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, resolveValue(body, value)]),
  );
}

function resolveValue(body: ScriptedBody, value: unknown): unknown {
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

// The newest item that matches: an item of a result that is a list, or else a call's input with its
// result.
function getEarlierField(body: ScriptedBody, earlier: EarlierResult): unknown {
  const items = collectToolResults(body, earlier.from).flatMap((result): unknown[] =>
    Array.isArray(result.value)
      ? result.value
      : [{ ...result.input, ...(isRecord(result.value) ? result.value : {}) }],
  );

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
