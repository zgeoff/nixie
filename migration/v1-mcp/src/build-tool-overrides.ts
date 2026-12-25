import type { V1Corrections } from './read-v1-corrections.ts';

// Your corrections of the servers' tools as the setting mcp_tool_overrides takes them, or null when
// there are none. v1 never said what kind of place a recipient is, so each kind is null, which the
// setting refuses until you fill it in.
export function buildToolOverrides(
  corrections: V1Corrections,
  servers: readonly string[],
): Readonly<Record<string, unknown>> | null {
  const overrides = servers.flatMap((server) =>
    Object.entries(corrections[server] ?? {}).map(
      ([tool, correction]) => [`${server}.${tool}`, buildOverride(server, correction)] as const,
    ),
  );

  return overrides.length === 0 ? null : Object.fromEntries(overrides);
}

type V1Correction = V1Corrections[string][string];

const READ_EFFECTS: ReadonlySet<string> = new Set(['read', 'fetch']);

function buildOverride(server: string, correction: V1Correction) {
  const reconcile = correction.reconcile;
  const recipients = collectArguments(correction.destinations);

  return {
    changes_data: correction.effects.some((effect) => !READ_EFFECTS.has(effect)),
    ...(recipients.length === 0
      ? {}
      : { destinations: Object.fromEntries(recipients.map((name) => [name, null])) }),
    ...(correction.amount === null ? {} : { amount: correction.amount }),
    ...(correction.content === null ? {} : { content: collectArguments(correction.content) }),
    ...(reconcile !== null && 'idempotencyKey' in reconcile
      ? { repeat_key: reconcile.idempotencyKey }
      : {}),
    ...(reconcile !== null && 'check' in reconcile
      ? { check: `${server}.${reconcile.check}` }
      : {}),
  };
}

// v1 named a place inside an argument, such as `to.email` or `to[]`. The setting names the argument.
function collectArguments(paths: readonly string[]): readonly string[] {
  return [...new Set(paths.map((path) => path.split(/[.[]/u)[0] ?? path))];
}
