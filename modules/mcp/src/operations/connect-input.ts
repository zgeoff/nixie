import { isSecretInText } from '@heynixie/secrets';
import { z } from 'zod';
import { parseServerAddress } from '../address/parse-server-address.ts';
import { parseServerRange } from '../address/parse-server-range.ts';

// The secrets service cuts a key out of what a server answers only from this length. It looks in the
// bytes, where a server can write a number in a form that reads as the key later, so a key can't be one.
const MIN_KEY_CHARS = 8;
const MAX_ABOUT_CHARS = 200;

const signInFields = z.strictObject({
  clientID: z
    .string()
    .trim()
    .regex(/^[!-~]{1,2048}$/u, 'write the client ID alone, with no space in it')
    .describe('The ID that the server gave the client you registered for nixie.'),
  scopes: z
    .array(z.string().regex(/^[!#-[\]-~]{1,256}$/u, 'write each scope as one word'))
    .max(50)
    .describe('What nixie may do there, as the server names it, such as beds.read.'),
});

const connectFields = z.strictObject({
  server: z
    .string()
    .regex(/^[a-z][a-z0-9]{0,31}$/u, 'use up to 32 lowercase letters and digits, a letter first')
    .describe('What to call the server, such as garden. Its tools are then named garden.<tool>.'),
  url: z.string().describe('The address of the server, such as https://garden.example/mcp.'),
  about: z
    .string()
    .trim()
    .regex(/^[^\r\n]*$/u, 'write one line')
    .max(MAX_ABOUT_CHARS)
    .optional()
    .describe('What the server is for, in one line.'),
  within: z
    .string()
    .optional()
    .describe('The private network that the server is in, such as 192.168.1.0/24.'),
  key: z
    .string()
    .trim()
    .min(MIN_KEY_CHARS)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .regex(/[^\d.+eE-]/u, 'paste a key that has more in it than a number')
    .optional()
    .describe('The key or token to paste. Leave it out in a change to keep the key.'),
  signIn: signInFields
    .optional()
    .describe('How nixie signs in to the server, for one that takes no key.'),
  replaces: z
    .literal(true)
    .optional()
    .describe('Changes the connected server of this name in place of connecting a new one.'),
});

// The log keeps the name, the address and the description, as typed and as nixie writes them, also when
// the check refuses them. It keeps no input that breaks the schema, so the schema is what refuses a key
// in any of them. It looks for the key first, so the user hears of that whatever else is wrong.
export const connectInput = connectFields.transform((input, ctx) => {
  const refuseField = (field: keyof typeof input, message: string) => {
    ctx.addIssue({ code: 'custom', path: [field], message });
  };

  if (input.key !== undefined) {
    const leaks = collectKeyLeaks(input.key, input);

    for (const leak of leaks) {
      refuseField(leak.field, leak.message);
    }

    if (leaks.some((leak) => leak.field === 'url')) {
      return z.NEVER;
    }
  }

  if (input.key !== undefined && input.signIn !== undefined) {
    refuseField('signIn', 'give a key or a sign-in, and not both');
  }

  if (input.key === undefined && input.signIn === undefined && input.replaces === undefined) {
    refuseField('key', 'paste a key, or say how to sign in');
  }

  const parsed = parseServerAddress(input.url);

  if (parsed.kind === 'invalid') {
    refuseField('url', parsed.reason);

    return z.NEVER;
  }

  const isRangeGiven = input.within !== undefined && input.within.trim() !== '';

  if (isRangeGiven && !parsed.url.startsWith('https:')) {
    refuseField('within', 'give an https address for a server in a private network');

    return z.NEVER;
  }

  const range = isRangeGiven
    ? parseServerRange(new URL(parsed.url).origin, input.within ?? '')
    : null;

  if (range?.kind === 'invalid') {
    refuseField('within', range.reason);

    return z.NEVER;
  }

  const { about, within: _typed, ...others } = input;

  // The parts that were left out stay out, so reading what this returns gives the same again.
  return {
    ...others,
    url: parsed.url,
    ...(about === undefined || about === '' ? {} : { about }),
    ...(range === null ? {} : { within: range.within }),
  };
});

export type ConnectInput = Omit<z.output<typeof connectFields>, 'about' | 'within'> & {
  readonly about?: string;
  readonly within?: string;
};

interface KeyLeak {
  readonly field: 'about' | 'server' | 'url';
  readonly message: string;
}

function collectKeyLeaks(
  key: string,
  input: Pick<z.output<typeof connectFields>, 'about' | 'server' | 'url'>,
): readonly KeyLeak[] {
  // A URL loses its tabs and line breaks first, and then each part that a .. takes back.
  const typed = input.url.replaceAll(/[\t\n\r]/gu, '');
  const addresses = [typed, URL.parse(typed)?.href ?? ''];

  return [
    ...(isSecretInText(key, input.server) ? [buildLeak('server', 'name')] : []),
    ...(isSecretInText(key, input.about ?? '') ? [buildLeak('about', 'description')] : []),
    ...(addresses.some((address) => isSecretInText(key, address, { isAddress: true }))
      ? [buildLeak('url', 'address')]
      : []),
  ];
}

function buildLeak(field: KeyLeak['field'], word: string): KeyLeak {
  return {
    field,
    message: `leave the key out of the ${word}, because nixie keeps the ${word} in its log`,
  };
}
