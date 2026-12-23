import type { ActionID } from '@heynixie/kernel';
import { z } from 'zod';
import { bindingSchema } from '../binding/binding-schema.ts';
import { httpsURL, privateRange } from '../service/sign-in-schema.ts';

const providerSchema = z
  .strictObject({
    authorizeURL: httpsURL,
    tokenURL: httpsURL,
    revokeURL: httpsURL.exactOptional(),
    issuer: z.string().min(1).exactOptional(),
    namesNoIssuer: z.literal(true).exactOptional(),
  })
  .refine(
    (provider) => provider.issuer !== undefined || provider.namesNoIssuer === true,
    'a provider gives its issuer, or says that it names none',
  );

// A path of nixie's own pages, and never the address of another site. The path that is judged is the
// one that is kept, as a browser reads it: /a/..//b.test is a path that names another site.
const localPath = z
  .string()
  .startsWith('/')
  .transform((path) => {
    const url = URL.parse(path, 'https://nixie.invalid');

    return url?.origin === 'https://nixie.invalid' ? url.pathname + url.search + url.hash : '';
  })
  .refine(
    (path) => /^\/(?!\/)/u.test(path),
    "returnTo is a path of nixie's own, such as /settings/connections",
  );

// Strict when stored too: a field that nixie doesn't know may have narrowed where the token goes.
export const pendingSignInSchema = z.strictObject({
  actionID: z.custom<ActionID>((value) => typeof value === 'string'),
  verifier: z.string().min(1),
  redirectURI: z.string().min(1),
  provider: providerSchema,
  clientID: z.string().min(1),
  clientRef: z.string().min(1).exactOptional(),
  scopes: z.array(z.string().regex(/^\S+$/u, 'a scope is one word')),
  sites: bindingSchema,
  returnTo: localPath,
  replaces: z.string().min(1).exactOptional(),
  mayWiden: z.boolean(),
  resource: z.string().min(1).exactOptional(),
  within: privateRange.exactOptional(),
});
