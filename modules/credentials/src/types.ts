import type { z } from 'zod';
import type { secretsSchema } from './file/secrets-schema';

export type SecretsFile = z.infer<typeof secretsSchema>;

export type FileGroup = 'model_credentials' | 'connector_credentials' | 'settings';

export interface FileCredentialRef {
  readonly backend: 'file';
  readonly group: FileGroup;
  readonly name: string;
}

export interface DatabaseCredentialRef {
  readonly backend: 'database';

  // a UUID: a connection, an OAuth client or a consent
  readonly credentialID: string;
}

// An entry of the vault, which fills a page and reaches no origin through a fetcher.
export interface VaultCredentialRef {
  readonly backend: 'vault';

  // the entry's random UUID
  readonly entryID: string;
}

export type CredentialRef = FileCredentialRef | DatabaseCredentialRef | VaultCredentialRef;

// A key that the user stored from the admin page, kept sealed in the database under the name that a
// model profile's `stored:<name>` reference holds.
export interface StoredCredentialRef {
  readonly backend: 'stored';
  readonly name: string;
}

export interface CredentialQuery {
  readonly class: 'model' | 'connector' | 'setting';

  // a deploymentReference, such as deployment:kagi
  readonly reference: string;

  // the config key that holds the reference, which a missing entry's error names
  readonly configKey?: string;
}

export type ResolveCredential = (query: CredentialQuery) => FileCredentialRef | null;

type Backend = CredentialRef['backend'];

export interface BindingRef<B extends Backend = Backend> {
  // a UUID
  readonly bindingID: string;
  readonly backend: B;

  // the reference's removal counter when the binding was made: after a removal advances it, every
  // handle that carries an older value refuses
  readonly removalCounter: number;
}

// Where an OAuth provider takes requests, and who it says it is.
export interface OAuthProvider {
  readonly tokenURL: string;
  readonly revokeURL?: string;

  // where the owner consents; no request of a connection's fetcher may reach its host
  readonly authorizeURL?: string;

  // the `iss` of the provider's ID tokens
  readonly issuer: string;

  // the OAuth client's public ID, which is the `aud` of its ID tokens
  readonly clientID: string;

  // The protected resource that every token request names, as RFC 8707 sets, such as an MCP
  // server's URL.
  readonly resource?: string;

  // A host on a private network, as a fetch option names it. Token and revoke requests to this host
  // pass on an address in the range, and every other host still needs a public address.
  readonly pairing?: { readonly host: string; readonly range: string };
}

export interface CredentialSpec {
  readonly kind: 'static' | 'model' | 'oauth_client' | 'oauth_token';

  // such as 'Kagi'
  readonly label: string;

  // where the value may go: https, except the deployment's own service
  readonly origins: readonly string[];

  // https hosts the value may also go to, by a suffix that starts with a dot, such as
  // '.api.fastmail.com', for a service whose session names a host of its own choosing. The dot
  // means only whole labels match: 'evilapi.fastmail.com' never passes '.api.fastmail.com'.
  readonly hostSuffixes?: readonly string[];

  // a static value goes in Authorization as Bearer when this is left out
  readonly placement?:
    | { readonly header: string; readonly scheme?: 'Bearer' }
    | { readonly basic: { readonly user: string } }
    | { readonly path: true };

  // an OAuth client or token names its provider, whose origins the spec must hold
  readonly provider?: OAuthProvider;
}

export interface FetchOptions {
  // 'same_origin' by default
  readonly redirects?: 'same_origin' | 'none';

  // the deployment's own service, such as the spend gateway: http and a private address pass
  readonly deploymentService?: true;

  // A host on a private network: a hop to this host passes when its resolved address falls in the
  // range, and every other host still needs a public address.
  readonly pairing?: { readonly host: string; readonly range: string };

  // The response may be a server-sent event stream. The fetcher then removes the value from each
  // event as it arrives, and never buffers the whole body.
  readonly stream?: true;
}

export type CredentialFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

// A WebSocket that the credential store opened, with the credential placed in its handshake.
export interface CredentialSocket {
  // throws once the socket has closed
  readonly send: (text: string) => void;

  // the text messages in order, scrubbed of the credential; one consumer, and the stream ends when
  // the socket closes
  readonly messages: AsyncIterable<string>;

  // closes the connection, and ends the message stream
  readonly close: () => void;
}

// The shape of `new WebSocket`, with the same checks as the fetcher: a `wss` URL is checked as the
// https URL of the same host.
export type CredentialSocketOpener = (
  url: string,
  init?: CredentialSocketInit,
) => Promise<CredentialSocket>;

interface CredentialSocketInit {
  readonly signal?: AbortSignal;

  // how long the handshake may take; 30 s when left out
  readonly timeoutMs?: number;
}

// The fetcher of one binding, which also opens a WebSocket under the same checks, because a
// WebSocket cannot pass through a request and a response.
export type CredentialFetcher = CredentialFetch & { readonly openSocket: CredentialSocketOpener };

export interface GrantRequest {
  readonly profileID: string;

  // the profile's raw credential reference, such as deployment:openrouter
  readonly credential: string;

  // What names a host-held secret. A secret that holds one profile's own key, such as a plan
  // route's key, is named by the profile; any other, by the credential, so profiles that share a
  // credential share the secret.
  readonly heldBy: 'credential' | 'profile';
  readonly header: 'bearer' | 'x-api-key';
  readonly host: string;
}
