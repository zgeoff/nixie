import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CLIENT_KINDS, CLIENT_SUBJECT_TYPE, TOKEN_ORIGIN } from '../constants.ts';
import { readClientUser } from '../state/read-client-user.ts';
import { readClient } from '../state/read-client.ts';
import type { GoogleClients, GoogleScope, GoogleSignIns } from '../types.ts';
import { clientInUse, describeClientInUse } from './client-in-use.ts';
import { clientInput } from './client-input.ts';

const clientOutput = z.object({ clientID: z.string() });

// The client that is set takes a new secret at any time. Another one takes its place only once nothing
// uses it.
export function buildSetClient(
  clients: Pick<GoogleClients, 'put'>,
  signIns: Pick<GoogleSignIns, 'list'>,
): Operation<
  GoogleScope,
  z.infer<typeof clientInput>,
  z.infer<typeof clientOutput>,
  z.infer<typeof clientInUse>
> {
  const readRefusal = async (tx: ReadTx<GoogleScope>, clientID: string) => {
    const set = await readClient(tx);

    const user =
      set === null || set.clientID === clientID ? null : await readClientUser(tx, signIns);

    return user === null ? null : { kind: 'client-in-use' as const, by: user };
  };

  return {
    description:
      'Sets the Google OAuth client nixie uses for sign-in. Setting the same client replaces its secret. {{ owner.nameAtSentenceStart }} can approve it on a card. A secret pasted in chat stays in that transcript.',
    input: clientInput,
    output: clientOutput,
    refusal: clientInUse,
    describeRefusal: describeClientInUse,
    secret: { input: ['clientSecret'] },
    check: async (input, tx) => {
      const refusal = await readRefusal(tx, input.clientID);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [TOKEN_ORIGIN],
      widensAccess: true,
    }),
    describe: (input) => ({
      sentence: 'Set the Google client that nixie signs you in with',
      fields: [{ label: 'Client ID', value: input.clientID }],
    }),
    apply: async (tx, input) => {
      const refusal = await readRefusal(tx, input.clientID);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const set = await readClient(tx);

      const secret = {
        value: input.clientSecret,
        label: 'the secret of your Google client',
        sites: {
          origins: [TOKEN_ORIGIN],
          methods: ['POST' as const],
          placement: { kind: 'client' as const },
        },
      };

      const named = set === null ? secret : { ...secret, ref: set.secretRef };

      const kept = await clients.put(tx, named);

      const subject =
        set === null
          ? tx.newSubject(CLIENT_SUBJECT_TYPE)
          : ({ type: CLIENT_SUBJECT_TYPE, id: set.subjectID } as const);

      await tx.append({
        kind: CLIENT_KINDS.set,
        subject,
        clear: { secretRef: kept.ref },
        payload: { clientID: input.clientID },
      });

      return done({ clientID: input.clientID });
    },
  };
}
