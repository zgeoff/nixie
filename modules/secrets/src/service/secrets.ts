import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service, ServiceContext } from '@heynixie/kernel';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretRef, SecretsScope, SecretsTables, SlotAccess } from '../stored/types.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { SecretDoor } from '../use/create-secret-door.ts';
import type { Network, OpenBrowser, SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachKey, readAttachable } from './attach-key.ts';
import type { SecretOptions, SecretsPorts } from './attach-key.ts';

type Tables = SecretsTables<'secrets', 'secret'>;

export interface SecretsOptions {
  // What every secret leaves through. It checks each address, and connects to the one it checked.
  readonly network: Network;
  readonly openBrowser: OpenBrowser;

  // The shortest value that is cut out of texts. 8 when left out.
  readonly minChars?: number;
}

export interface PasskeyTap {
  readonly actionID: string;
  readonly ref: string;
  readonly key: CryptoKey;
}

export interface SecretsService extends Service<typeof SECRETS_SERVICE> {
  // For the plan's scrubText: cuts every secret nixie knows.
  readonly scrubText: (text: string) => string;

  // The web surface answers a question through this when a passkey tap came with it. The answer says
  // whether it approved the action, and the key is good for nothing when it didn't.
  readonly answerWithTap: (tap: PasskeyTap, answer: () => Promise<boolean>) => Promise<boolean>;
}

const MIN_CHARS = 8;
const END_EVERY_MS = 60_000;
const END_BACK_OFF_MS = 5000;

// How long a provider has to answer that it ended a secret.
const TELL_TIMEOUT_MS = 30_000;
const ENDED_KIND = 'secrets.ended';

// Uses a withdrawn secret for the last time, to tell its provider. none: it has no provider.
type TellProvider = (
  ref: SecretRef,
  signal: AbortSignal,
) => Promise<'ended' | 'refused' | 'unknown' | 'none'>;

// The secrets service: it keeps every feature's secrets, and is the one place they leave by. Each
// feature reaches only its own, because the service names the holder in each ref.
export function secrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub({ minChars: options.minChars ?? MIN_CHARS });
  const stored = secretsFor<Tables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const kit = defineFeature<Tables>()({
    name: SECRETS_SERVICE,
    subjects: { secret: {} },
    migrations: stored.migrations,
  });

  const create = kit.port(stored.create);
  const replace = kit.port(stored.replace);
  const list = kit.readPort(stored.list);
  const listWithdrawn = kit.readPort(stored.listWithdrawn);

  // By each use's prefix.
  const tellers = new Map<string, TellProvider>();

  // The last step, with what the provider answered, in one commit.
  const writeEnded = kit.port(
    async (tx, ref: SecretRef, provider: Awaited<ReturnType<TellProvider>>) => {
      await stored.erase(tx, ref);

      await tx.append({
        kind: ENDED_KIND,
        subject: tx.newSubject('secrets.secret'),
        clear: { ref, provider },
      });
    },
  );

  const running: { door: SecretDoor | null; context: ServiceContext | null } = {
    door: null,
    context: null,
  };

  const waitForTimeout = async (signal: AbortSignal): Promise<'unknown'> => {
    await running.context?.clock.sleep(TELL_TIMEOUT_MS, signal);

    return 'unknown';
  };

  const attachUse = (
    installed: InstalledUse,
    door: SecretDoor,
    context: ServiceContext,
    known: Promise<void>,
  ): (() => void) => {
    const use = readAttachable(installed)[attachKey];
    const type = use.options.type;
    const prefix = `${installed.feature}/${type}/`;
    const uses = door.forFeature({ feature: installed.feature, type });

    // Another holder's ref is refused before anything is looked up.
    const parseOwnRef = (ref: string): SecretRef => {
      if (!ref.startsWith(prefix)) {
        throw new SecretRefusedError(`${installed.feature} has no such ${type}`);
      }

      return parseSecretRef(ref);
    };

    const access: SlotAccess<SecretsScope<'secrets', 'secret', Tables>> = {
      read: (work) => context.read(work),
      write: (work) => context.write(work),
    };

    const toUse = (ref: SecretRef, given: SecretOptions): SecretUse => ({
      ref,
      source: stored.source(ref, access.read),
      binding: given.binding,
      ...(given.grant === undefined
        ? {}
        : { grant: { ...given.grant, slot: stored.slot(ref, access) } }),
    });

    const withdraw = kit.port((tx, ref: SecretRef) => uses.withdraw(tx, ref, stored.withdraw));

    const ports: SecretsPorts = {
      add: (wired, added) => create(wired, added.value, { label: added.label, prefix }),
      list: async (wired) => {
        const heads = await list(wired);
        const ended = await listWithdrawn(wired);

        return heads.filter((head) => head.ref.startsWith(prefix) && !ended.includes(head.ref));
      },
      replace: (wired, ref, value, base) => replace(wired, parseOwnRef(ref), value, { base }),
      fetch: async (ref, url, init) => {
        await known;

        return uses.fetch(toUse(parseOwnRef(ref), use.options), url, init);
      },
      connect: async (ref, url, signal) => {
        await known;

        return uses.connect(toUse(parseOwnRef(ref), use.options), url, signal);
      },
      fillPage: async (fill) => {
        await known;

        const binding = use.options.binding;

        return uses.fillPage({
          ...fill,
          fields: fill.fields.map((field) => ({
            control: field.control,
            use: toUse(parseOwnRef(field.ref), {
              ...use.options,
              binding:
                field.cardPart === undefined
                  ? binding
                  : { ...binding, placement: { kind: 'typed', cardPart: field.cardPart } },
            }),
          })),
        });
      },
      end: async (wired, ref) => {
        const withdrawn = await withdraw(wired, parseOwnRef(ref));

        return withdrawn.kind === 'applied';
      },
    };

    tellers.set(prefix, async (ref, signal) => {
      await known;

      return use.options.grant?.revokeURL === undefined
        ? 'none'
        : uses.revoke(toUse(ref, use.options), stored.lastSource(ref, access.read), signal);
    });

    const release = use.attach(ports);

    return () => {
      tellers.delete(prefix);

      release();
    };
  };

  // Ends what a feature gave up: tells the provider, then erases. A crash between the two tells it twice,
  // which changes nothing. A secret whose feature is gone has nobody to tell, so it is only erased.
  const endSecrets = kit.worker({
    name: 'end-secrets',
    everyMs: END_EVERY_MS,
    backOffMs: END_BACK_OFF_MS,
    wakesOnCommit: true,
    work: async (context) => {
      const refs = await context.read((tx) => listWithdrawn(tx.wired));

      for (const ref of refs) {
        const tell = tellers.get(ref.slice(0, ref.lastIndexOf('/') + 1));

        const late = new AbortController();

        const signal = AbortSignal.any([context.signal, late.signal]);

        const provider =
          tell === undefined
            ? 'none'
            : await Promise.race([tell(ref, signal), waitForTimeout(signal)]);

        late.abort();

        // nixie is stopping, so the next start tells the provider again.
        if (context.signal.aborted) {
          return;
        }

        await context.write((tx) => writeEnded(tx.wired, ref, provider));
      }
    },
  });

  return {
    key: SECRETS_SERVICE,
    owner: kit.feature({
      operations: {},
      workers: [endSecrets],
      projections: [
        kit.projection(stored.projection),
        kit.projection({
          name: 'ended',
          version: '1',
          kinds: [ENDED_KIND],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    }),
    check: readRepeatedType,
    scrubText: scrub.scrubText,
    answerWithTap: (tap, answer) => {
      if (running.door === null) {
        throw new Error('the secrets service is not running');
      }

      const [feature = '', type = ''] = tap.ref.split('/');

      return running.door.answerWithTap({ ...tap, owner: { feature, type } }, answer);
    },
    start: (uses, context) => {
      const door = createSecretDoor({
        network: options.network,
        openBrowser: options.openBrowser,
        clock: context.clock,
        scrub,
      });

      running.door = door;
      running.context = context;

      // Every kept value is known before one is used, so an answer that echoes another is cut too.
      // Each use waits for it and fails with it, so a failure here is not lost.
      const known = context.read((tx) => stored.readIntoScrub(tx));

      void Promise.allSettled([known]);
      const releases = uses.map((installed) => attachUse(installed, door, context, known));

      return {
        stop: () => {
          for (const release of releases) {
            release();
          }

          running.door = null;
          running.context = null;

          return Promise.resolve([]);
        },
      };
    },
  };
}

function readRepeatedType(uses: readonly InstalledUse[]): string | null {
  const names = uses.map(
    (installed) => `${installed.feature}/${readAttachable(installed)[attachKey].options.type}`,
  );

  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined ? null : `two uses are named ${repeated}; give each its own type`;
}
