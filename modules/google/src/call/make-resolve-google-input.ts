import { buildReconnectPath } from '@heynixie/connections/connector';
import type { JSONObject } from '@heynixie/log/records';
import type { InputResolution, ToolResolveContext } from '@heynixie/tools/definition';
import { buildConnectionUnavailable } from '@heynixie/tools/definition';
import { parseItemID } from '../gmail/parse-item-id';
import type { GmailAccess } from '../gmail/types';
import { buildConnectionChoice } from './build-connection-choice';
import { forgottenOutcome } from './forgotten-outcome';
import { isOutsidePins } from './is-outside-pins';
import { readPinnedContexts } from './read-pinned-contexts';
import { resolveLiveConnection } from './resolve-live-connection';

// Names the connection of a Calendar or Drive call before anything else reads it, as the Gmail tools
// do: the prefix of each item ID in `itemKeys`, or the `connection` argument, or the only live Google
// connection. The input it returns always holds `connection`.
export function makeResolveGoogleInput(
  access: GmailAccess,
  itemKeys: readonly string[],
): (input: JSONObject, context: ToolResolveContext) => Promise<InputResolution> {
  return async (input, context) => {
    const prefixes = collectPrefixes(input, itemKeys);

    if (prefixes === 'bad_id') {
      return {
        status: 'error',
        message: 'BAD_ITEM_ID: an ID of a Google item starts with its connection and a dot',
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

function collectPrefixes(input: JSONObject, itemKeys: readonly string[]): string[] | 'bad_id' {
  const texts = itemKeys
    .map((key) => input[key])
    .filter((value) => value !== undefined && value !== null);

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
