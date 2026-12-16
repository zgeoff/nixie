import type { OperationTable } from '../host/collect-operations.ts';
import type { Actor, CallContext } from '../types.ts';
import { parseCallContext } from './parse-call-context.ts';

// Who makes each call through one client, fixed when the client is made.
export interface Caller {
  readonly actor: Actor;
  readonly grant: ReadonlySet<string>;
  readonly context: CallContext;
}

// Throws on a grant or a context that only a bug in the distribution can build.
export function buildCaller(
  actor: Actor,
  grant: readonly string[],
  context: CallContext,
  operations: OperationTable,
): Caller {
  const unknown = grant.find((name) => !operations.has(name));

  if (unknown !== undefined) {
    throw new Error(`the grant names ${unknown}, which no feature declares`);
  }

  const parsed = parseCallContext(context);

  if (parsed.kind === 'invalid') {
    throw new Error(parsed.issue);
  }

  return { actor, grant: new Set(grant), context: parsed.input };
}
