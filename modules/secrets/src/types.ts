import type { KnownAs, ValueForm } from './scrub/types.ts';

// The shape of the global fetch that the bound fetch sends through. The distribution passes the
// network's, which owns address checks; a test passes a recorder.
export type HttpSend = (url: string, init: RequestInit) => Promise<Response>;

// What a holder gets: the same shape, with the secret placed inside and scrubbed from the reply.
export type BoundFetch = (url: string, init?: RequestInit) => Promise<Response>;

type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

// How the scrub looks for a text. as-text: in every form of it, once it is long enough. as-lone-digits:
// however short it is, and only where no digit stands beside it, nor a letter once it holds one.
// never: not at all, for one that reads like too many other texts.
export type PartHiding = 'as-text' | 'as-lone-digits' | 'never';

// The parts of a value that is a JSON object of texts, by the name of each. Only its feature knows
// what a part is.
export type SecretParts = Readonly<Record<string, { readonly hide: PartHiding }>>;

export type ExpiryPart = 'month' | 'year';

// Typed into a page in nixie's own browser. No request of nixie's own carries it.
export interface TypedPlacement {
  readonly kind: 'typed';

  // What a mark calls the value, such as password. A mark for a part adds the name of the part.
  readonly noun?: string;

  // For a value with parts. A fill types one of them into a field, and never the whole value. It goes
  // only where the approved action says.
  readonly parts?: SecretParts;

  // For a value whose tab takes no click, scroll, picture or download while the page holds it.
  readonly whileTyped?: 'hold-tab';
}

// What the scrub knows of a value besides its text.
export type ValueShape = Pick<TypedPlacement, 'noun' | 'parts'>;

// Where the secret goes in the request. A bearer scheme writes "Bearer <secret>". A stand-in
// placement is for a guest: the guest puts the public stand-in in the header, and a request without
// it is refused.
export type Placement =
  | { readonly kind: 'header'; readonly header: string; readonly scheme?: 'bearer' }
  | { readonly kind: 'query'; readonly name: string }

  // The secret is the password beside a user name that isn't secret.
  | { readonly kind: 'basic'; readonly user: string }
  | TypedPlacement

  // An OAuth client's own secret. Only nixie's sign-ins send it, to the token site that it names.
  | { readonly kind: 'client' }
  | {
      readonly kind: 'stand-in';
      readonly header: string;
      readonly standIn: string;
      readonly scheme?: 'bearer';
    };

// Where a secret may go: each origin as scheme, host and port, and each path as a prefix that ends
// at a slash.
export interface Binding {
  readonly origins: readonly string[];

  // https hosts by a suffix that starts with a dot, such as .api.example.com, for a service that
  // names its hosts as it goes. A typed secret uses only origins.
  readonly hostSuffixes?: readonly string[];
  readonly paths?: readonly string[];
  readonly methods: readonly HttpMethod[];
  readonly placement: Placement;
}

// For a value with parts, whose places the approved action names: the site as its one host, and each
// payment frame by its origin.
interface ApprovedSites {
  readonly approvedByAction: true;
  readonly placement: TypedPlacement & { readonly parts: SecretParts };
}

// Where a secret may go, and how it is placed there. Of a list, the first binding that fits is used.
export type Sites = Binding | readonly Binding[] | ApprovedSites;

export type SecretRead =
  | { readonly kind: 'present'; readonly value: string }
  | { readonly kind: 'missing' }

  // only its key opens it, which nixie keeps nowhere in the open
  | { readonly kind: 'sealed' }

  // it is only signed with, and never leaves nixie
  | { readonly kind: 'key-pair' };

// What a site takes as a password.
export interface PasswordLimits {
  // 8 to 64. The password has 24 characters, or this many when fewer.
  readonly maxLength?: number;

  // true when left out
  readonly symbols?: boolean;
}

// Read at each request, so a rotated value takes effect with no restart.
export interface SecretSource {
  readonly read: (signal: AbortSignal) => Promise<SecretRead>;

  // The value to try once more with, after the site answered 401 to the refused one. Left out for a
  // value that nothing renews, which is never tried twice.
  readonly readAfterRefusal?: (refused: string, signal: AbortSignal) => Promise<SecretRead>;
}

// Every secret value the host has read, scrubbed from every text it is given.
export interface SecretScrub {
  // Knows a value from now on, in the way that its owner says it is hidden.
  readonly add: (value: string, known?: KnownAs) => void;

  // Knows a value no more, for one that was sealed. A secret of the distribution's own stays known.
  readonly remove: (value: string) => void;

  // The forms of one value at any length, with the mark it is known by, for what comes back from a
  // place that the value went to.
  readonly buildForms: (value: string, hide?: PartHiding) => readonly ValueForm[];

  // Scrubs a value until the function it returns is called, for one that nixie must not go on
  // knowing, such as a value on a page that the tab has left. hide is for a part of a value alone,
  // which is scrubbed at any length.
  readonly hold: (value: string, hide?: PartHiding) => () => void;
  readonly scrubText: (text: string) => string;

  // Whether a host name holds a value, in any letter case.
  readonly isInHost: (host: string) => boolean;

  // The same as scrubText for bytes of any kind, which come back as they were when they hold no secret.
  readonly scrubBytes: (bytes: Uint8Array) => Uint8Array;

  // Compiles the patterns of every value added so far, which a first scrub would do otherwise.
  readonly prepare: () => void;
}
