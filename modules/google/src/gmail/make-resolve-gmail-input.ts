import { buildReconnectPath } from '@heynixie/connections/connector';
import type { JSONObject } from '@heynixie/log/records';
import type { InputResolution, ToolResolveContext } from '@heynixie/tools/definition';
import { buildConnectionUnavailable } from '@heynixie/tools/definition';
import { buildConnectionChoice } from '../call/build-connection-choice';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { isOutsidePins } from '../call/is-outside-pins';
import { readPinnedContexts } from '../call/read-pinned-contexts';
import { resolveLiveConnection } from '../call/resolve-live-connection';
import { parseItemID } from './parse-item-id';
import type { GmailAccess } from './types';

// Names the connection of a call before anything else reads it. The connection is the prefix of
// each item ID the call passes, or the `connection` argument, or the only live Google connection.
// The input it returns always holds `connection`, so a queued action's arguments name it.
export function makeResolveGmailInput(
  access: GmailAccess,
): (input: JSONObject, context: ToolResolveContext) => Promise<InputResolution> {
  return async (input, context) => {
    const prefixes = collectPrefixes(input);

    if (prefixes === 'bad_id') {
      return {
        status: 'error',
        message: 'BAD_ITEM_ID: an ID of a Gmail item starts with its connection and a dot',
      };
    }

    const named = typeof input['connection'] === 'string' ? [input['connection']] : [];
    const connections = [...new Set([...prefixes, ...named])];

    if (connections.length > 1) {
      return {
        status: 'error',
        message:
          'mixed_connections: the call names items of more than one connection, and a call ' +
          'reaches one',
      };
    }

    const [wanted] = connections;

    // A connection outside the pins resolves with no read of its account, so the decision point is
    // where the call is denied.
    if (wanted !== undefined && isOutsidePins(wanted, context.pinned)) {
      return { status: 'ok', input: { ...input, connection: wanted } };
    }

    if (wanted !== undefined) {
      const [chosen] = await access.readLiveContexts(wanted);

      return chosen === undefined ? forgottenOutcome : resolveLiveConnection(chosen, input);
    }

    const live = await readPinnedContexts(access, context.pinned);

    const [only] = live;

    if (only === undefined) {
      return context.pinned === undefined
        ? buildConnectionUnavailable({ reconnectPath: buildReconnectPath() })
        : forgottenOutcome;
    }

    if (live.length > 1) {
      return buildConnectionChoice(live);
    }

    return resolveLiveConnection(only, input);
  };
}

const itemKeys = ['message', 'draft', 'after'] as const;

function collectPrefixes(input: JSONObject): string[] | 'bad_id' {
  const threads: unknown = input['threads'];
  const threadTexts: readonly unknown[] = Array.isArray(threads) ? threads : [];

  const texts: readonly unknown[] = [
    ...itemKeys.map((key) => input[key]).filter((value) => value !== undefined && value !== null),
    ...threadTexts,
  ];

  const prefixes: string[] = [];

  for (const text of texts) {
    const parsed = typeof text === 'string' ? parseItemID(text) : null;

    if (parsed === null) {
      return 'bad_id';
    }

    prefixes.push(parsed.connection);
  }

  return [...new Set(prefixes)];
}
