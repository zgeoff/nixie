import { CredentialRemovedError } from '@heynixie/credentials';
import { CredentialRefusalError } from '@heynixie/egress/credential';
import { readClientByID } from '../client/read-client-by-id';
import { buildProviderSpec } from '../provider/build-provider-spec';
import type { ServiceContext } from '../service-context';
import { pickRowAttention } from '../status/pick-row-attention';
import { pickStatusSince } from '../status/pick-status-since';
import { probeConnectionBroken } from '../status/probe-connection-broken';
import { writeCallFailed } from '../status/write-call-failed';
import type { ConnectionContext, ConnectionRow } from '../types';
import { buildReconnectPath } from './build-reconnect-path';
import { openConnectionValues } from './open-connection-values';
import { readConnectionRowByID } from './read-connection-rows';

// What a tool, an attempt or a check of one live connection gets. Null when the connection is not
// live: unknown, forgotten, or a consent that has not finished.
export async function readConnectionContext(
  context: ServiceContext,
  connectionID: string,
): Promise<ConnectionContext | null> {
  const row = await readConnectionRowByID(context.log, connectionID);

  if (row?.binding !== 'enabled' || row.token_fingerprint === null) {
    return null;
  }

  return readRowContext(context, row);
}

interface RowContextOptions {
  // a call that fails while the connection is in a break leaves a record, so the return counts it;
  // a tool's context sets it, and a poll's or a check's does not
  readonly isCaller?: boolean;
}

// The context of a row, which a consent builds before it has a fingerprint.
export async function readRowContext(
  context: ServiceContext,
  row: ConnectionRow,
  options: RowContextOptions = {},
): Promise<ConnectionContext | null> {
  const client = await readClientByID(context, row.oauth_client_id);

  if (client === null) {
    return null;
  }

  const opened = await openConnectionValues(context.log, [row]);

  const values = opened.get(row.connection_id);

  // A tool call holds one context, and notes one failure however many requests it sends.
  let hasNoted = false;

  const noteCallFailed = async (callAtMs: number): Promise<void> => {
    if (!hasNoted) {
      hasNoted = true;

      await writeCallFailed(context, row.connection_id, callAtMs);
    }
  };

  // A call registers the binding itself, so a context a tool holds across a consent that renewed the
  // connection reads the counter of its own time.
  const readResponse: ConnectionContext['fetch'] = async (input, init) => {
    const binding = await context.store.registerDatabase(
      { backend: 'database', credentialID: row.connection_id },
      buildProviderSpec(context.endpoints, {
        kind: 'oauth_token',
        clientID: client.provider_client_id,
      }),
    );

    const send = context.store.fetcher(binding, context.endpoints.apiOrigins);

    // A context that a tool holds across the moment the user turns the connection off sends nothing.
    const current = await readConnectionRowByID(context.log, row.connection_id);

    if (current !== null && current.turned_off_at !== null) {
      throw new CredentialRefusalError('the user turned this connection off');
    }

    if (options.isCaller !== true) {
      return send(input, init);
    }

    // The store moves a connection back to `active` when a request answers, so the break is read
    // before the request leaves.
    const callAtMs = context.now();

    const wasBroken = await probeConnectionBroken(context, row.connection_id);

    const noteOnce = async (): Promise<void> => {
      if (wasBroken) {
        await noteCallFailed(callAtMs);
      }
    };

    const response = await send(input, init).catch(async (error: unknown) => {
      await noteOnce();

      if (error instanceof CredentialRemovedError) {
        const latest = await readConnectionRowByID(context.log, row.connection_id);

        const changed =
          latest?.binding === 'enabled' && latest.removal_counter !== current?.removal_counter;

        if (latest?.binding === 'enabled' && latest.turned_off_at !== null) {
          throw new CredentialRefusalError('The user turned this connection off.');
        }

        // A new consent can replace a connection while the old request is in flight.
        const guidance = changed
          ? 'The connection changed during the request. Check the outcome before trying again.'
          : 'This connection is unavailable. Ask the user to reconnect the account if access is still needed.';

        throw new CredentialRefusalError(guidance);
      }

      throw error;
    });

    if (!response.ok) {
      await noteOnce();
    }

    return response;
  };

  return {
    connectionID: row.connection_id,
    connection: row.short_id,
    account: values?.account?.email ?? '',
    fetch: readResponse,
    readUnavailable: async (afterUnauthorised = false) => {
      const fresh = await readConnectionRowByID(context.log, row.connection_id);

      if (fresh === null) {
        return null;
      }

      const attention = pickRowAttention(fresh, context.now());

      if (attention === 'disconnected') {
        return {
          status: 'disconnected',
          sinceMs: pickStatusSince(fresh, 'disconnected'),
          reconnectPath: '/admin',
        };
      }

      if (
        afterUnauthorised &&
        fresh.binding === 'enabled' &&
        attention !== 'needs_consent' &&
        fresh.retry_at !== null &&
        fresh.retry_at > context.now()
      ) {
        return { status: 'failing', reconnectPath: buildReconnectPath(fresh.short_id) };
      }

      if (attention !== 'needs_consent') {
        return null;
      }

      if (options.isCaller === true) {
        await noteCallFailed(context.now());
      }

      return {
        status: 'needs_consent',
        sinceMs: pickStatusSince(fresh, 'needs_consent'),
        reconnectPath: buildReconnectPath(fresh.short_id),
      };
    },
  };
}
