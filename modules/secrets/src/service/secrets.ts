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
  const erase = kit.port(stored.erase);
  const running: { door: SecretDoor | null } = { door: null };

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

        return heads.filter((head) => head.ref.startsWith(prefix));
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
      withdraw: (wired, ref) => withdraw(wired, parseOwnRef(ref)),
      revoke: async (ref, signal) => {
        await known;

        const own = parseOwnRef(ref);

        return uses.revoke(toUse(own, use.options), stored.lastSource(own, access.read), signal);
      },
      erase: (wired, ref) => erase(wired, parseOwnRef(ref)),
    };

    return use.attach(ports);
  };

  return {
    key: SECRETS_SERVICE,
    owner: kit.feature({ operations: {}, projections: [kit.projection(stored.projection)] }),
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
