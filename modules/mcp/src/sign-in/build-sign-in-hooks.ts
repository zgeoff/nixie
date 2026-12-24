import type { SignInOptions } from '@heynixie/secrets';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import type { MCPScope } from '../types.ts';

// What a sign-in does to the server that it is for.
export function buildSignInHooks(
  list: Pick<ServerList, 'list'>,
): Omit<SignInOptions<MCPScope>, 'type'> {
  return {
    onSignedIn: async (tx, signedIn) => {
      const found = list
        .list()
        .map((server) => ({ id: server.id, access: server.access }))
        .find(
          (server) =>
            server.access.kind === 'sign-in' && server.access.begun?.signIn === signedIn.signIn,
        );

      const begun = found?.access.kind === 'sign-in' ? found.access.begun : null;

      // The throw keeps no token.
      if (found === undefined || begun === null) {
        throw new Error('the server that this sign-in was for is gone or changed');
      }

      await tx.append({
        kind: MCP_KINDS.signedIn,
        subject: { type: SERVER_SUBJECT_TYPE, id: found.id },
        payload: { tokenRef: signedIn.ref, actionID: begun.actionID },
      });
    },

    // The page that the browser comes back to says why.
    onFailed: () => Promise.resolve(),
    onChanged: async (tx, changed) => {
      const ended = list
        .list()
        .find(
          (server) =>
            server.access.kind === 'sign-in' &&
            server.access.tokenRef === changed.ref &&
            !server.access.isEnded,
        );

      if (changed.now === 'ended' && ended !== undefined) {
        await tx.append({
          kind: MCP_KINDS.signInEnded,
          subject: { type: SERVER_SUBJECT_TYPE, id: ended.id },
        });
      }
    },
  };
}
