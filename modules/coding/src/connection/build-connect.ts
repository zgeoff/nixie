import { done, parseContact, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { isSecretInText } from '@heynixie/secrets';
import { z } from 'zod';
import { CHANGES_CODING, CODING_KINDS, SERVICE_SUBJECT_TYPE } from '../constants.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope } from '../types.ts';
import { parseServiceAddress } from './parse-service-address.ts';
import { toContacts } from './to-contacts.ts';

// The secrets service cuts a key out of what the service answers only from this length.
const MIN_KEY_CHARS = 8;

// A daemon and its target. The target may hold a slash of its own, and no blank stands beside the first.
const TARGET_FORM = /^[a-z][a-z0-9-]{0,30}\/\S/u;

const connectFields = z.strictObject({
  url: z.string().describe('The address of the coding service, such as https://coding.example.'),
  key: z
    .string()
    .trim()
    .min(MIN_KEY_CHARS)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .describe('The key or token to paste.'),
  principal: z
    .string()
    .trim()
    .min(1)
    .describe('The name that nixie signs in with, for logs and errors, such as nixie.'),
  targets: z
    .array(
      z
        .string()
        .trim()
        .regex(TARGET_FORM, 'write each machine as daemon/target, such as studio/default'),
    )
    .min(1)
    .describe(
      'The machines nixie may use, each as daemon/target, the usual one first, such as ["studio/default"].',
    ),
  agent: z
    .string()
    .trim()
    .min(1)
    .exactOptional()
    .describe(
      'The agent of a start that names none. Leave it out for the usual one of the service.',
    ),
  within: z
    .string()
    .trim()
    .exactOptional()
    .describe('The private range the service is in, such as 192.168.1.0/24.'),
});

// The log keeps each field but the key, so the schema refuses a key in any of them.
const connectInput = connectFields.transform((input, ctx) => {
  const typed = input.url.replaceAll(/[\t\n\r]/gu, '');
  const addresses = [typed, URL.parse(typed)?.href ?? ''];
  const others = [input.principal, input.agent ?? '', input.within ?? '', ...input.targets];

  if (
    addresses.some((address) => isSecretInText(input.key, address, { isAddress: true })) ||
    others.some((text) => isSecretInText(input.key, text))
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['url'],
      message: 'leave the key out of the address and the other fields, because nixie logs them',
    });

    return z.NEVER;
  }

  const parsed = parseServiceAddress(input.url);

  if (parsed.kind === 'invalid') {
    ctx.addIssue({ code: 'custom', path: ['url'], message: parsed.reason });

    return z.NEVER;
  }

  if (
    input.within !== undefined &&
    parseContact({ origin: parsed.origin, within: input.within }).kind === 'invalid'
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['within'],
      message: 'write one range, such as 192.168.1.0/24',
    });

    return z.NEVER;
  }

  return { ...input, url: parsed.url };
});

const connectOutput = z.object({ serviceID: z.string() });
const connectRefusal = z.object({ kind: z.literal('other-service'), url: z.string() });

type ConnectInput = z.output<typeof connectInput>;

type ConnectRefusal = z.output<typeof connectRefusal>;

// Keeps the key with no request. The service's place is in the contacts, so this action stands in for
// your answer each time the background reads go there.
export function buildConnect(
  parts: Pick<CodingParts, 'keys'>,
): Operation<CodingScope, ConnectInput, z.output<typeof connectOutput>, ConnectRefusal> {
  const readRefusal = async (
    tx: ReadTx<CodingScope>,
    input: ConnectInput,
  ): Promise<ConnectRefusal | null> => {
    const service = await readService(tx);

    return service === null || service.origin === new URL(input.url).origin
      ? null
      : { kind: 'other-service', url: service.url };
  };

  return {
    description:
      'Connects a coding service so you can start and follow sessions. Reconnecting to the same address replaces the key, machines and agent and keeps the sessions. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.',
    input: connectInput,
    output: connectOutput,
    refusal: connectRefusal,
    describeRefusal: (refusal) => `nixie is connected to ${refusal.url}. Disconnect it first.`,
    secret: { input: ['key'] },
    check: async (input, tx) => {
      const refusal = await readRefusal(tx, input);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({
      ...CHANGES_CODING,
      widensAccess: true,
      contacts: toContacts(toPlace(input)),
    }),
    describe: (input) => ({
      sentence: 'Connect the coding service',
      fields: [
        { label: 'Address', value: input.url },
        { label: 'Machines', value: input.targets.join(', ') },
        ...(input.within === undefined ? [] : [{ label: 'Private range', value: input.within }]),
      ],
    }),
    apply: async (tx, input) => {
      const refusal = await readRefusal(tx, input);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const service = await readService(tx);

      const place = toPlace(input);

      const kept = await parts.keys.put(tx, {
        value: input.key,
        sites: {
          origins: [place.origin],
          paths: [`${new URL(input.url).pathname.replace(/\/$/u, '')}/`],
          methods: ['GET', 'POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        ...(service === null
          ? { label: 'the key of the coding service' }
          : { ref: service.keyRef }),
      });

      const subject =
        service === null
          ? tx.newSubject(SERVICE_SUBJECT_TYPE)
          : ({ type: SERVICE_SUBJECT_TYPE, id: service.serviceID } as const);

      await tx.append({
        kind: CODING_KINDS.connected,
        subject,
        clear: {
          url: input.url,
          origin: place.origin,
          within: place.within,
          targets: [...new Set(input.targets)],
          agent: input.agent ?? null,
          principal: input.principal,
          keyRef: kept.ref,
          connectedBy: tx.action.id,
        },
      });

      return done({ serviceID: subject.id });
    },
  };
}

function toPlace(input: Pick<ConnectInput, 'url' | 'within'>) {
  return { origin: new URL(input.url).origin, within: input.within ?? null };
}
