import { parse } from 'tldts';
import { z } from 'zod';

// A wss site takes sockets alone, and an https site takes requests and sockets. A plain one is for a
// machine at home, and the network says at each request whether a secret may go there.
const origin = z
  .string()
  .refine(
    (text) => /^(?:https?|wss?):\/\//u.test(text) && URL.parse(text)?.origin === text,
    'write a site as https://host or wss://host, with nothing after',
  );

// A suffix sits below one registered domain, because .co.uk or .s3.amazonaws.com spans many
// owners' hosts.
const hostSuffix = z.string().refine((text) => {
  const host = text.slice(1);
  const registered = parse(host, { allowPrivateDomains: true }).domain;

  return (
    /^(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?){2,}$/u.test(text) &&
    registered !== null &&
    registered !== host
  );
}, 'write a suffix as a dot and names below one registered domain, such as .api.example.com');

const header = z.string().min(1);
const scheme = z.literal('bearer').exactOptional();
const cardPart = z.enum(['number', 'expiry', 'security-code']).exactOptional();

const placement = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('header'), header, scheme }),
  z.strictObject({ kind: z.literal('query'), name: z.string().min(1) }),
  z.strictObject({ kind: z.literal('basic'), user: z.string() }),
  z.strictObject({ kind: z.literal('typed'), cardPart }),
  z.strictObject({ kind: z.literal('client') }),
  z.strictObject({ kind: z.literal('stand-in'), header, standIn: z.string().min(1), scheme }),
]);

// Strict for a stored binding too: a field that nixie doesn't know may have narrowed where the secret
// goes.
export const bindingSchema = z
  .strictObject({
    origins: z.array(origin),
    hostSuffixes: z.array(hostSuffix).exactOptional(),
    paths: z.array(z.string()).exactOptional(),
    methods: z.array(z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])),
    placement,
  })
  .refine(
    (binding) => binding.origins.length > 0 || (binding.hostSuffixes ?? []).length > 0,
    'name a site the secret may go to',
  )
  .refine(
    (binding) =>
      binding.placement.kind !== 'typed' ||
      binding.origins.every((site) => /^(?:https|wss):/u.test(site)),
    'a secret that is typed goes only to a page at https://host',
  )
  .refine(
    (binding) => binding.placement.kind !== 'typed' || binding.hostSuffixes === undefined,
    'a secret that is typed names each page’s site in full',
  );
