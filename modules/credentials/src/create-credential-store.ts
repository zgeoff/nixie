import { systemClock } from '@heynixie/clock';
import type { Clock } from '@heynixie/clock';
import type { AddressCheck } from '@heynixie/egress/address';
import { makeAddressCheck } from '@heynixie/egress/address';
import type { WriteGuard } from '@heynixie/log/records';
import type { SecretSpec } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import { parse } from 'tldts';
import { createCredentialFetcher } from './fetch/create-credential-fetcher';
import { waitForAbort } from './fetch/wait-for-abort';
import { waitForCallerAbort } from './fetch/wait-for-caller-abort';
import type { Secrets } from './file/load-secrets';
import { readFingerprint } from './fingerprint/read-fingerprint';
import { readHeldName } from './grant/read-held-name';
import { readHostHeldName } from './grant/read-host-held-name';
import { createHeldCredentials } from './held/create-held-credentials';
import type { HeldCredentials, HeldHandle } from './held/create-held-credentials';
import { CredentialRemovedError } from './held/credential-removed-error';
import type {
  CredentialRecorder,
  HeldBackend,
  HeldState,
  RefreshOutcome,
  RevokeResult,
  StoredInfo,
  TokenExchange,
  TokenResult,
} from './held/types';
import { createCredentialSocketOpener } from './socket/create-credential-socket-opener';
import { readStoredValue } from './stored/read-stored-value';
import { writeStoredValue } from './stored/write-stored-value';
import type {
  BindingRef,
  CredentialFetch,
  CredentialFetcher,
  CredentialRef,
  CredentialSocketOpener,
  CredentialSpec,
  DatabaseCredentialRef,
  FetchOptions,
  FileCredentialRef,
  GrantRequest,
  OAuthProvider,
  ResolveCredential,
  StoredCredentialRef,
} from './types';
import { createVaultSection } from './vault/create-vault-section';
import type { VaultStoreSection } from './vault/create-vault-section';
import type { VaultBackend } from './vault/types';

export interface HeldWiring {
  readonly backend: HeldBackend;
  readonly recorder: CredentialRecorder;
}

export interface CredentialStoreOptions {
  readonly secrets: Pick<Secrets, 'readFileValue' | 'fingerprintKey' | 'ownValues'>;
  readonly resolveHost: (host: string) => Promise<readonly string[]>;

  // web fetch's deny list: the deployment's egress denies beside the non-public ranges
  readonly denied: readonly string[];

  // The database backend's storage, and the log the store writes its records to. Without it the
  // store holds file credentials alone. The store calls it at the first database credential, so a
  // server can build the store before the log it needs has started.
  readonly held?: () => HeldWiring;

  // The vault's backend, which the store calls at the first vault credential, so a server can build
  // the store before the log that the vault needs has started.
  readonly vault?: () => VaultBackend;

  // the clock a refresh reads, and that times each provider request; the system clock by default
  readonly clock?: Clock;

  // how long a request to an OAuth provider's token or revoke endpoint may take, in ms on the
  // clock; 30 seconds by default
  readonly tokenRequestTimeoutMs?: number;

  // what a test replaces to reach a loopback site
  readonly test?: {
    readonly checkAddress?: AddressCheck;
    readonly ca?: string;
    readonly transport?: (url: string, init: RequestInit) => Promise<Response>;
  };
}

// What a grant tells the caller to put in the sandbox's grant spec.
export interface GrantedSecret {
  readonly secret: string;
  readonly reference?: string;
  readonly fingerprint?: string;
}

interface GrantSandboxes {
  readonly probeSecret: (name: string) => Promise<boolean>;
  readonly addSecret: (secret: SecretSpec) => Promise<void>;
}

type GrantSource =
  | BindingRef<'file'>
  | { readonly hostHeld: true }
  | { readonly stored: StoredCredentialRef };

export interface CredentialStore extends VaultStoreSection {
  readonly register: (ref: FileCredentialRef, spec: CredentialSpec) => BindingRef<'file'>;

  // A database reference reads its removal counter, so its binding carries the counter's value.
  readonly registerDatabase: (
    ref: DatabaseCredentialRef,
    spec: CredentialSpec,
  ) => Promise<BindingRef<'database'>>;

  // `openSocket` takes a file credential alone, and a `wss` URL matches the https origin of its host.
  // null: no credential, the same checks. A database binding takes an OAuth token: the fetcher
  // refreshes it before it expires, and refreshes once and retries once on a 401.
  readonly fetcher: (
    binding: BindingRef | null,
    origins: readonly string[],
    options?: FetchOptions,
  ) => CredentialFetcher;

  // A model credential the sandbox host holds has no binding. The broker secret goes in through the
  // sandbox adapter, which records the grant.
  readonly grant: (
    source: GrantSource,
    sandboxes: GrantSandboxes,
    request: GrantRequest,
  ) => Promise<GrantedSecret>;

  // Seals a key under the name and saves it, replacing the key stored before, and returns its
  // fingerprint. The value joins the live set of own values at once. The guard runs in the write
  // transaction, and a refusal stores nothing and returns null.
  readonly writeStored: (name: string, value: string, guard?: WriteGuard) => Promise<string | null>;

  // What each stored key shows: its name, its fingerprint and when it was saved. Never a value.
  readonly readStoredInfo: () => Promise<readonly StoredInfo[]>;

  // Turns an OAuth client's code into tokens, saved under the credential the request names.
  readonly exchange: (
    client: BindingRef<'database'>,
    request: TokenExchange,
  ) => Promise<TokenResult>;

  // One refresh per credential at a time: a caller that arrives during one waits for its outcome.
  readonly refresh: (binding: BindingRef<'database'>) => Promise<RefreshOutcome>;

  // refreshes when the token expires within 5 minutes or 7 days passed since the last success, and
  // the backoff after a failure has run out; null when it did not send
  readonly refreshIfDue: (binding: BindingRef<'database'>) => Promise<RefreshOutcome | null>;

  // null when the credential holds no token yet
  readonly readStatus: (binding: BindingRef<'database'>) => Promise<HeldState | null>;

  // Sends the credential's refresh token to the provider's revoke URL once, and says how it ended.
  // It still reads a token whose removal began, and its key must not have gone: otherwise it sends
  // nothing and answers `not_attempted`.
  readonly revoke: (binding: BindingRef<'database'>) => Promise<RevokeResult>;

  // Removes a database credential and advances its removal counter in one transaction. Every
  // handle made before it refuses from then on, and a refresh in flight saves nothing.
  readonly remove: (ref: DatabaseCredentialRef) => Promise<void>;

  // Removes a database credential as `remove` does, and then deletes the key that sealed its token,
  // so nothing readable stays in the database or in a backup. The caller never reads the token.
  readonly forget: (ref: DatabaseCredentialRef) => Promise<void>;

  // Gives the values that a credential's tokens hold in the live set to another credential that now
  // holds those tokens, so the second credential's removal clears them.
  readonly moveOwnValues: (from: DatabaseCredentialRef, to: DatabaseCredentialRef) => Promise<void>;

  // At start: a refresh that sent and never saved a result marks its credential `needs_consent`.
  readonly recover: () => Promise<void>;

  // The keyed fingerprint of a value, which shows a rotation without showing the value.
  readonly readFingerprint: (value: string) => Promise<string>;
}

// What a part of the server takes to resolve a reference and to fetch or grant with the result.
export interface CredentialAccess {
  readonly resolveCredential: ResolveCredential;
  readonly store: CredentialStore;
}

interface Binding {
  readonly ref: CredentialRef;
  readonly spec: CredentialSpec;
}

const defaultTokenRequestTimeoutMs = 30_000;

export function createCredentialStore(options: CredentialStoreOptions): CredentialStore {
  const bindings = new Map<string, Binding>();
  const ids = new Map<string, string>();

  const checkAddress = options.test?.checkAddress ?? makeAddressCheck(options.denied);
  const clock = options.clock ?? systemClock;

  const fetcherChecks = {
    resolveHost: options.resolveHost,
    checkAddress,
    ...(options.test?.ca === undefined ? {} : { ca: options.test.ca }),
    ...(options.test?.transport === undefined ? {} : { transport: options.test.transport }),
  };

  const heldHolder: { current: HeldCredentials | null } = { current: null };
  const heldWiringHolder: { current: HeldWiring | null } = { current: null };

  const requireHeldWiring = (): HeldWiring => {
    invariant(
      options.held !== undefined,
      'a database or stored credential needs the store to be made with a held backend',
    );

    heldWiringHolder.current ??= options.held();

    return heldWiringHolder.current;
  };

  const requireHeld = (): HeldCredentials => {
    heldHolder.current ??= createHeld(requireHeldWiring());

    return heldHolder.current;
  };

  const createHeld = (wiring: HeldWiring): HeldCredentials =>
    createHeldCredentials({
      backend: wiring.backend,
      recorder: wiring.recorder,
      fingerprintKey: options.secrets.fingerprintKey,
      ownValues: options.secrets.ownValues,
      clock,
      requestTimeoutMs: options.tokenRequestTimeoutMs ?? defaultTokenRequestTimeoutMs,
      makeProviderFetch: (provider, bodyValues) =>
        createCredentialFetcher(fetcherChecks, {
          spec: null,
          readValue: () => null,
          bodyValues,
          origins: normalizeOrigins(listProviderURLs(provider)),
          options: {
            redirects: 'none',
            ...(provider.pairing === undefined ? {} : { pairing: provider.pairing }),
          },
        }),
    });

  const getBinding = (ref: BindingRef): Binding => {
    const binding = bindings.get(ref.bindingID);

    invariant(binding !== undefined, 'a binding comes from register');

    return binding;
  };

  const toHandle = (ref: BindingRef<'database'>): HeldHandle => {
    const binding = getBinding(ref);

    invariant(binding.ref.backend === 'database', 'a database binding names a database reference');
    invariant(binding.spec.provider !== undefined, 'a database binding names its OAuth provider');

    return {
      credentialID: binding.ref.credentialID,
      removalCounter: ref.removalCounter,
      label: binding.spec.label,
      provider: binding.spec.provider,
    };
  };

  const addBinding = (ref: CredentialRef, spec: CredentialSpec): string => {
    const key = JSON.stringify([ref, spec]);
    const known = ids.get(key);
    const bindingID = known ?? crypto.randomUUID();

    if (known === undefined) {
      const normalized = freezeSpec(spec);

      requireProviderOrigins(normalized);

      ids.set(key, bindingID);
      bindings.set(bindingID, { ref, spec: normalized });
    }

    return bindingID;
  };

  const registerDatabase = async (
    ref: DatabaseCredentialRef,
    spec: CredentialSpec,
  ): Promise<BindingRef<'database'>> => {
    const bindingID = addBinding(ref, spec);

    const removalCounter = await requireHeld().readCounter(ref.credentialID);

    return { bindingID, backend: 'database', removalCounter };
  };

  const vaultSection = createVaultSection({ backend: options.vault, addBinding, getBinding });

  const register = (ref: FileCredentialRef, spec: CredentialSpec): BindingRef<'file'> => {
    const bindingID = addBinding(ref, spec);

    options.secrets.ownValues.add({
      group: ref.group,
      name: ref.name,
      value: options.secrets.readFileValue(ref),
      isAlways: ref.group === 'settings',
    });

    return { bindingID, backend: 'file', removalCounter: 0 };
  };

  const createFetch = (
    ref: BindingRef | null,
    origins: readonly string[],
    fetchOptions: FetchOptions = {},
  ): CredentialFetch => {
    const binding = ref === null ? null : getBinding(ref);
    const allowed = normalizeOrigins(origins);

    for (const origin of allowed) {
      if (binding !== null && !binding.spec.origins.includes(origin)) {
        throw new Error(`${origin} is not an origin of the credential ${binding.spec.label}`);
      }
    }

    const makeSender = (
      readValue: () => string | null | Promise<string | null>,
      withSendCheck?: <T>(start: () => T) => Promise<T>,
    ) =>
      createCredentialFetcher(fetcherChecks, {
        spec: binding?.spec ?? null,
        readValue,
        origins: allowed,
        options: fetchOptions,
        ...(binding?.spec.provider === undefined
          ? {}
          : { oauthHostnames: listOAuthHostnames(binding.spec.provider) }),
        ...(withSendCheck === undefined ? {} : { withSendCheck }),
      });

    if (ref === null || binding === null) {
      return makeSender(() => null);
    }

    if (binding.ref.backend === 'file') {
      const fileRef = binding.ref;

      return makeSender(() => options.secrets.readFileValue(fileRef));
    }

    if (binding.ref.backend === 'vault') {
      throw new Error('a vault credential fills a page and reaches no origin through a fetcher');
    }

    const handle = toHandle({ ...ref, backend: 'database' });
    const checkHandle = () => requireHeld().checkCounter(handle);

    const withSendCheck = <T>(start: () => T): Promise<T> =>
      requireHeld().withSendCheck(handle, start);

    const send = makeSender(() => requireHeld().readAccessToken(handle), withSendCheck);
    const sendRefreshed = makeSender(() => requireHeld().readCurrentToken(handle), withSendCheck);

    const sendWithRetry: CredentialFetch = async (input, init) => {
      const first = await send(input, init);

      await checkHandle();

      if (first.status !== 401) {
        return first;
      }

      const outcome = await requireHeld().refresh(handle);

      if (outcome === 'removed') {
        throw new CredentialRemovedError(binding.spec.label);
      }

      if (outcome !== 'saved') {
        await checkHandle();

        return first;
      }

      const second = await sendRefreshed(input, init);

      await checkHandle();

      if (second.status === 401) {
        await requireHeld().markFailing(handle, 'unauthorised');
      }

      return second;
    };

    // A removal aborts every request in flight on the credential, so a fetch that races it ends
    // with the removal's error instead of an answer, even while it waits on a refresh. The caller's
    // own signal ends the fetch the same way, so a slow refresh cannot hold a call past its time.
    return async (input, init) => {
      const replayable = await readReplayableInit(init);

      const request = requireHeld().trackRequest(handle.credentialID);

      try {
        const signal =
          replayable?.signal === undefined || replayable.signal === null
            ? request.signal
            : AbortSignal.any([replayable.signal, request.signal]);

        const sending = Promise.allSettled([sendWithRetry(input, { ...replayable, signal })]);

        // The race reports the outcome. A send that loses it ends in the background.
        const raced = await Promise.race([
          sending,
          waitForAbort(request.signal, new CredentialRemovedError(binding.spec.label)),
          waitForCallerAbort(replayable?.signal),
        ]);

        if (raced === 'aborted') {
          throw new DOMException('the call ended before the request did', 'AbortError');
        }

        const [outcome] = raced;

        if (outcome.status === 'rejected') {
          throw outcome.reason;
        }

        return outcome.value;
      } catch (error) {
        if (request.signal.aborted) {
          throw new CredentialRemovedError(binding.spec.label);
        }

        throw error;
      } finally {
        request.end();
      }
    };
  };

  const createSocketOpener = (
    ref: BindingRef | null,
    origins: readonly string[],
  ): CredentialSocketOpener => {
    const binding = ref === null ? null : getBinding(ref);

    if (binding === null || binding.ref.backend !== 'file') {
      return () => Promise.reject(new Error('a socket takes a file credential'));
    }

    const fileRef = binding.ref;

    return createCredentialSocketOpener(fetcherChecks, {
      spec: binding.spec,
      readValue: () => options.secrets.readFileValue(fileRef),
      origins: normalizeOrigins(origins),
      options: {},
    });
  };

  const readGrantValue = async (
    source: BindingRef<'file'> | { readonly stored: StoredCredentialRef },
  ): Promise<{ reference: string; value: string }> => {
    if ('stored' in source) {
      const name = source.stored.name;
      const backend = requireHeldWiring().backend;

      return {
        reference: `stored:${name}`,
        value: await readStoredValue(backend, options.secrets.ownValues, name),
      };
    }

    const binding = getBinding(source);

    invariant(binding.ref.backend === 'file', 'a file binding names a file reference');

    return {
      reference: `deployment:${binding.ref.name}`,
      value: options.secrets.readFileValue(binding.ref),
    };
  };

  return {
    register,
    registerDatabase,
    ...vaultSection,
    fetcher: (ref, origins, fetchOptions) =>
      Object.assign(createFetch(ref, origins, fetchOptions), {
        openSocket: createSocketOpener(ref, origins),
      }),
    grant: async (source, sandboxes, request) => {
      if ('hostHeld' in source) {
        const name = await readHostHeldName(request, sandboxes);

        await sandboxes.addSecret({
          name,
          value: null,
          host: request.host,
          header: request.header,
        });

        return { secret: name };
      }

      const granted = await readGrantValue(source);

      const reference = granted.reference;
      const value = granted.value;

      const fingerprint = await readFingerprint(value, options.secrets.fingerprintKey);
      const name = await readHeldName(request, value, options.secrets.fingerprintKey);

      await sandboxes.addSecret({
        name,
        value,
        host: request.host,
        header: request.header,
        reference,
        fingerprint,
      });

      return { secret: name, reference, fingerprint };
    },
    writeStored: (name, value, guard) =>
      writeStoredValue(requireHeldWiring().backend, options.secrets, { name, value, guard }),
    readStoredInfo: () => requireHeldWiring().backend.readStoredInfo(),
    exchange: (client, request) => requireHeld().exchange(toHandle(client), request),
    refresh: (binding) => requireHeld().refresh(toHandle(binding)),
    refreshIfDue: (binding) => requireHeld().refreshIfDue(toHandle(binding)),
    readStatus: (binding) => requireHeld().readState(toHandle(binding)),
    revoke: (binding) => requireHeld().revoke(toHandle(binding)),
    remove: (ref) => requireHeld().remove(ref.credentialID),
    forget: (ref) => requireHeld().forget(ref.credentialID),
    moveOwnValues: (from, to) => requireHeld().moveOwnValues(from.credentialID, to.credentialID),
    recover: () => requireHeld().recover(),
    readFingerprint: (value) => readFingerprint(value, options.secrets.fingerprintKey),
  };
}

function normalizeOrigins(origins: readonly string[]): readonly string[] {
  return origins.map((origin) => new URL(origin).origin);
}

function listProviderURLs(provider: OAuthProvider): readonly string[] {
  return [provider.tokenURL, ...(provider.revokeURL === undefined ? [] : [provider.revokeURL])];
}

// A handle keeps a copy of the spec, so a caller that changes the object it passed in afterwards
// cannot move the origins the credential may reach.
function freezeSpec(spec: CredentialSpec): CredentialSpec {
  return Object.freeze({
    ...spec,
    origins: Object.freeze(normalizeOrigins(spec.origins)),
    ...(spec.hostSuffixes === undefined
      ? {}
      : {
          hostSuffixes: Object.freeze(spec.hostSuffixes.map((suffix) => requireHostSuffix(suffix))),
        }),
    ...(spec.placement === undefined ? {} : { placement: Object.freeze({ ...spec.placement }) }),
    ...(spec.provider === undefined ? {} : { provider: Object.freeze({ ...spec.provider }) }),
  });
}

// A suffix sits strictly below one registrable domain, because a public suffix such as .co.uk, or a
// registrable domain such as amazonaws.com that holds public suffixes, spans unrelated owners' hosts.
function requireHostSuffix(suffix: string): string {
  const isWellFormed = /^(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?){2,}$/u.test(suffix);
  const host = suffix.slice(1);
  const registered = parse(host, { allowPrivateDomains: true }).domain;

  if (!isWellFormed || registered === null || registered === host) {
    throw new Error(
      `${suffix} is not a host suffix: write a dot and lowercase labels below one registrable domain, such as .api.example.com`,
    );
  }

  return suffix;
}

// A provider's endpoints go through the fetcher, whose origins the credential's spec must name.
function requireProviderOrigins(spec: CredentialSpec): void {
  if (spec.provider === undefined) {
    return;
  }

  for (const origin of normalizeOrigins(listProviderURLs(spec.provider))) {
    if (!spec.origins.includes(origin)) {
      throw new Error(`${origin} is not an origin of the credential ${spec.label}`);
    }
  }
}

// The hosts that a credential's fetcher never reaches, so a tool cannot request a token. A provider
// that names a resource guards that resource on its own hosts, so only the /oauth2/ paths stay
// refused there.
function listOAuthHostnames(provider: OAuthProvider): readonly string[] {
  if (provider.resource !== undefined) {
    return [];
  }

  return [provider.tokenURL, provider.revokeURL, provider.authorizeURL]
    .filter((url) => url !== undefined)
    .map((url) => new URL(url).hostname.toLowerCase());
}

// A request body that is a stream is read once, so the retry after a refresh needs the bytes.
async function readReplayableInit(init: RequestInit | undefined): Promise<RequestInit | undefined> {
  if (!(init?.body instanceof ReadableStream)) {
    return init;
  }

  const buffer = await new Response(init.body).arrayBuffer();

  return { ...init, body: new Uint8Array(buffer) };
}
