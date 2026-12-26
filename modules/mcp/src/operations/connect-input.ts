import { z } from 'zod';
import { parseServerAddress } from '../address/parse-server-address.ts';
import { parseServerRange } from '../address/parse-server-range.ts';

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
  signIn: signInFields.describe('How nixie signs in to the server.'),
  replaces: z
    .literal(true)
    .optional()
    .describe('Changes the connected server of this name in place of connecting a new one.'),
});

// Reads the address and the range in the one form that nixie keeps, shows and uses.
export const connectInput = connectFields.transform((input, ctx) => {
  const refuseField = (field: keyof typeof input, message: string) => {
    ctx.addIssue({ code: 'custom', path: [field], message });
  };

  const parsed = parseServerAddress(input.url);

  if (parsed.kind === 'invalid') {
    refuseField('url', parsed.reason);

    return z.NEVER;
  }

  const isRangeGiven = input.within !== undefined && input.within.trim() !== '';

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
