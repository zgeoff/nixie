import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service, ServiceContext, WiredRead } from '@heynixie/kernel';
import { parseBinding } from '../binding/parse-binding.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type {
  SecretHead,
  SecretRef,
  SecretReplace,
  SecretsScope,
  SlotAccess,
} from '../stored/types.ts';
import type { Binding } from '../types.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { SecretDoor } from '../use/create-secret-door.ts';
import type { Network, OpenBrowser, SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachKey, readAttachable } from './attach-key.ts';
import type { GrantOptions, HeldSecretHead, OwnGrant, SecretsPorts } from './attach-key.ts';
import { HOLDINGS_MIGRATION, HOLDINGS_PROJECTION, HOLDING_KINDS } from './holdings-projection.ts';
import type { EndingOutcome, ServiceTables } from './holdings-projection.ts';
import { readPlacing, writePlacing } from './placing.ts';

type Tables = ServiceTables;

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

// Uses a withdrawn secret for the last time, to tell its provider.
type TellProvider = (ref: SecretRef, signal: AbortSignal) => Promise<EndingOutcome>;

// The secrets service: it keeps every feature's secrets, and is the one place they leave by. Each
// feature reaches only its own, because the service names the holder in each ref.
export function secrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub({ minChars: options.minChars ?? MIN_CHARS });
  const stored = secretsFor<Tables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const kit = defineFeature<Tables>()({
    name: SECRETS_SERVICE,
    subjects: { secret: {} },
    migrations: [...stored.migrations, HOLDINGS_MIGRATION],
  });

  const create = kit.port(stored.create);
  const replace = kit.port(stored.replace);
  const list = kit.readPort(stored.list);
  const listWithdrawn = kit.readPort(stored.listWithdrawn);

  // By each use's prefix.
  const tellers = new Map<string, TellProvider>();

  const readPlaced = kit.readPort(readPlacing);
  const place = kit.port(writePlacing);

  const writeSwitch = kit.port(
    async (tx, ref: SecretRef, isOff: boolean): Promise<SecretReplace> => {
      const found = await stored.source(ref, (work) => work(tx)).read(new AbortController().signal);

      if (found.kind === 'missing') {
        return { kind: 'missing' };
      }

      await tx.append({
        kind: isOff ? HOLDING_KINDS.turnedOff : HOLDING_KINDS.turnedOn,
        subject: tx.newSubject('secrets.secret'),
        clear: { ref },
      });

      return { kind: 'applied', version: 0 };
    },
  );

  // Keeps the secret's own sign-in, and changes only where it may go.
  const writeRebound = kit.port(
    async (tx, ref: SecretRef, binding: Binding): Promise<SecretReplace> => {
      const found = await stored.source(ref, (work) => work(tx)).read(new AbortController().signal);

      if (found.kind === 'missing') {
        return { kind: 'missing' };
      }

      const placing = await readPlacing(tx, ref);

      const grant = placing.kind === 'own' ? placing.grant : undefined;

      await writePlacing(tx, ref, { binding, ...(grant === undefined ? {} : { grant }) });

      return { kind: 'applied', version: 0 };
    },
  );

  const readOutcome = kit.readPort(async (tx, ref: SecretRef) => {
    const row = await tx.db
      .selectFrom('secrets_endings')
      .select('outcome')
      .where('ref', '=', ref)
      .executeTakeFirst();

    if (row !== undefined) {
      return row.outcome;
    }

    const withdrawn = await stored.listWithdrawn(tx);

    return withdrawn.includes(ref) ? ('pending' as const) : null;
  });

  // Every value the service seals itself, so it is cut from texts like any other.
  const readOwnClients = kit.readPort(async (tx) => {
    const rows = await tx.db.selectFrom('secrets_bindings').select('ref').execute();

    for (const row of rows) {
      const placing = await readPlacing(tx, parseSecretRef(row.ref));

      if (placing.kind === 'own' && placing.grant !== undefined) {
        scrub.add(placing.grant.clientSecret);
      }
    }
  });

  // The last step, with what the provider answered, in one commit.
  const writeEnded = kit.port(async (tx, ref: SecretRef, outcome: EndingOutcome) => {
    const row = await tx.db
      .selectFrom('secrets_bindings')
      .select('subject_id')
      .where('ref', '=', ref)
      .executeTakeFirst();

    await stored.erase(tx, ref);

    if (row !== undefined) {
      await tx.forget({ type: 'secrets.secret', id: row.subject_id });
    }

    await tx.append({
      kind: HOLDING_KINDS.ended,
      subject: tx.newSubject('secrets.secret'),
      clear: { ref, outcome },
    });
  });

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

    // Where the secret may go now. Its value is read later, in a transaction of its own, which checks
    // that nothing changed since.
    const readUse = async (ref: SecretRef, isLast = false): Promise<SecretUse> => {
      const placing = await context.read((tx) => readPlaced(tx.wired, ref));

      if (placing.isOff && !isLast) {
        throw new SecretRefusedError(`the user turned this ${type} off`);
      }

      const own = placing.kind === 'own' ? placing : undefined;
      const binding = own?.binding ?? use.options.binding;

      if (placing.kind === 'lost' || binding === undefined) {
        throw new SecretRefusedError(
          `nixie can't tell where this ${type} may go, so it goes nowhere`,
        );
      }

      const grant = own?.grant === undefined ? use.options.grant : toGrant(own.grant);

      const readCurrent: SlotAccess<SecretsScope<'secrets', 'secret', Tables>> = {
        read: (work) =>
          context.read(async (tx) => {
            const now = await readPlaced(tx.wired, ref);

            if (!isLast && (now.isOff || now.seq !== placing.seq)) {
              throw new SecretRefusedError(
                `where this ${type} may go changed, so nixie sent nothing`,
              );
            }

            return work(tx);
          }),
        write: access.write,
      };

      return {
        ref,
        source: stored.source(ref, readCurrent.read),
        binding,
        ...(grant === undefined
          ? {}
          : { grant: { ...grant, slot: stored.slot(ref, readCurrent) } }),
      };
    };

    const readHead = async (wired: WiredRead, head: SecretHead): Promise<HeldSecretHead> => {
      const placing = await readPlaced(wired, head.ref);

      const own = placing.kind === 'own' ? placing.binding : undefined;

      return {
        ...head,
        binding: placing.kind === 'lost' ? null : (own ?? use.options.binding ?? null),
        isOff: placing.isOff,
      };
    };

    const interrupt = kit.port((tx, ref: SecretRef) => {
      uses.interrupt(tx, ref);

      return Promise.resolve();
    });

    const withdraw = kit.port((tx, ref: SecretRef) => uses.withdraw(tx, ref, stored.withdraw));

    const ports: SecretsPorts = {
      add: async (wired, added) => {
        if (added.binding === undefined && use.options.binding === undefined) {
          throw new SecretRefusedError(`say where this ${type} may go`);
        }

        const head = await create(wired, added.value, { label: added.label, prefix });

        if (added.binding !== undefined || added.grant !== undefined) {
          if (added.grant !== undefined) {
            scrub.add(added.grant.clientSecret);
          }

          await place(wired, head.ref, {
            ...(added.binding === undefined ? {} : { binding: parseBinding(added.binding) }),
            ...(added.grant === undefined ? {} : { grant: added.grant }),
          });
        }

        return readHead(wired, head);
      },
      list: async (wired) => {
        const heads = await list(wired);
        const ended = await listWithdrawn(wired);

        const own = heads.filter(
          (head) => head.ref.startsWith(prefix) && !ended.includes(head.ref),
        );

        return Promise.all(own.map((head) => readHead(wired, head)));
      },
      replace: (wired, ref, value, base) => replace(wired, parseOwnRef(ref), value, { base }),
      fetch: async (ref, url, init) => {
        await known;

        const held = await readUse(parseOwnRef(ref));

        return uses.fetch(held, url, init);
      },
      connect: async (ref, url, signal) => {
        await known;

        const held = await readUse(parseOwnRef(ref));

        return uses.connect(held, url, signal);
      },
      fillPage: async (fill) => {
        await known;

        const fields = await Promise.all(
          fill.fields.map(async (field) => {
            const held = await readUse(parseOwnRef(field.ref));

            const placement = held.binding.placement;
            const cardPart = field.cardPart;

            return {
              control: field.control,
              use:
                cardPart === undefined || placement.kind !== 'typed'
                  ? held
                  : {
                      ...held,
                      binding: { ...held.binding, placement: { ...placement, cardPart } },
                    },
            };
          }),
        );

        return uses.fillPage({ ...fill, fields });
      },
      end: async (wired, ref) => {
        const withdrawn = await withdraw(wired, parseOwnRef(ref));

        return withdrawn.kind === 'applied';
      },
      readEnding: (wired, ref) => readOutcome(wired, parseOwnRef(ref)),
      rebind: async (tx, ref, binding) => {
        if (!tx.action.widensAccess) {
          throw new SecretRefusedError(
            `an action that changes where a ${type} may go says that it widens access`,
          );
        }

        const own = parseOwnRef(ref);

        const changed = await writeRebound(tx.wired, own, parseBinding(binding));

        await interrupt(tx.wired, own);

        return changed.kind === 'applied';
      },
      turnOff: async (wired, ref) => {
        const own = parseOwnRef(ref);

        const changed = await writeSwitch(wired, own, true);

        await interrupt(wired, own);

        return changed.kind === 'applied';
      },
      turnOn: async (wired, ref) => {
        const changed = await writeSwitch(wired, parseOwnRef(ref), false);

        return changed.kind === 'applied';
      },
    };

    tellers.set(prefix, async (ref, signal) => {
      await known;

      const held = await readUse(ref, true);

      if (held.grant === undefined) {
        return 'not-attempted';
      }

      const told = await uses.revoke(held, stored.lastSource(ref, access.read), signal);

      return told === 'ended' ? 'confirmed' : told;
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

        const outcome: EndingOutcome =
          tell === undefined
            ? 'not-attempted'
            : await Promise.race([tell(ref, signal), waitForTimeout(signal)]);

        late.abort();

        // nixie is stopping, so the next start tells the provider again.
        if (context.signal.aborted) {
          return;
        }

        await context.write((tx) => writeEnded(tx.wired, ref, outcome));
      }
    },
  });

  return {
    key: SECRETS_SERVICE,
    owner: kit.feature({
      operations: {},
      workers: [endSecrets],
      projections: [kit.projection(stored.projection), kit.projection(HOLDINGS_PROJECTION)],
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
      const known = context.read(async (tx) => {
        await stored.readIntoScrub(tx);

        await readOwnClients(tx.wired);
      });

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

function toGrant(own: OwnGrant): GrantOptions {
  return {
    ...own,
    clientSecret: { read: () => Promise.resolve({ kind: 'present', value: own.clientSecret }) },
  };
}

function readRepeatedType(uses: readonly InstalledUse[]): string | null {
  const names = uses.map(
    (installed) => `${installed.feature}/${readAttachable(installed)[attachKey].options.type}`,
  );

  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined ? null : `two uses are named ${repeated}; give each its own type`;
}
