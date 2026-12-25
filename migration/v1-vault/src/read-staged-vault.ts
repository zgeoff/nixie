import type { StagedStore } from '@heynixie/v1-import/extension';
import {
  ENTRY_KINDS,
  ENTRY_SUBJECT_TYPE,
  GROUP_KINDS,
  GROUP_SUBJECT_TYPE,
  LOCK_KINDS,
  LOCK_SUBJECT_TYPE,
} from '@heynixie/vault/import';
import { z } from 'zod';
import type { KeptEntry, KeptGroup, KeptVault } from './collect-vault-mismatches.ts';

const lockPair = z.object({ publicKey: z.string(), salt: z.string() });
const lockCopy = z.object({ copy: z.string() });

// What the staged store keeps of the vault, from the events themselves.
export async function readStagedVault(target: Pick<StagedStore, 'read'>): Promise<KeptVault> {
  const events = await readVaultEvents(target);

  const listKind = (kind: string) => events.filter((event) => event.kind === kind);
  const [pair] = listKind(LOCK_KINDS.setUp);
  const [recovery] = listKind(LOCK_KINDS.recoveryCopySet);
  const keptPair = pair === undefined ? null : lockPair.parse(pair.payload);

  return {
    groups: collectGroups(events),
    entries: collectEntries(events),
    lock: {
      publicKey: keptPair?.publicKey ?? null,
      salt: keptPair?.salt ?? null,
      recoveryCopy: recovery === undefined ? null : lockCopy.parse(recovery.payload).copy,
      copies: new Map(
        listKind(LOCK_KINDS.copyAdded).map((event) => [
          z.object({ passkeyID: z.string() }).parse(event.clear).passkeyID,
          lockCopy.parse(event.payload).copy,
        ]),
      ),
    },
  };
}

const PAGE_SIZE = 1000;

interface StagedEvent {
  readonly kind: string;
  readonly subjectID: string;
  readonly shortID: string | null;
  readonly clear: unknown;

  // null for an erased event
  readonly payload: unknown;
}

const SUBJECT_TYPES: ReadonlySet<string> = new Set([
  ENTRY_SUBJECT_TYPE,
  GROUP_SUBJECT_TYPE,
  LOCK_SUBJECT_TYPE,
  'secrets.secret',
]);

// Every event of the vault and its secrets, with each payload opened.
function readVaultEvents(target: Pick<StagedStore, 'read'>): Promise<readonly StagedEvent[]> {
  return target.read(async (tx, log) => {
    const events: StagedEvent[] = [];
    let afterSeq = 0;

    for (;;) {
      const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

      for (const event of page.filter((one) => SUBJECT_TYPES.has(one.subject.type))) {
        const payload = await log.readPayload(tx, event.eventID);

        events.push({
          kind: event.kind,
          subjectID: event.subject.id,
          shortID: event.shortID,
          clear: event.clear,
          payload: payload.kind === 'present' ? payload.payload : null,
        });
      }

      const last = page.at(-1);

      if (last === undefined) {
        return events;
      }

      afterSeq = last.seq;
    }
  });
}

function collectGroups(events: readonly StagedEvent[]): ReadonlyMap<string, KeptGroup> {
  const chosen = events.findLast((event) => event.kind === GROUP_KINDS.defaultSet)?.subjectID;

  return new Map(
    events
      .filter((event) => event.kind === GROUP_KINDS.added)
      .map((event) => [
        event.subjectID,
        {
          shortID: event.shortID,
          name: z.object({ name: z.string() }).parse(event.payload).name,
          isDefault: event.subjectID === chosen,
        },
      ]),
  );
}

const SECRET_STORED = 'secrets.secret-stored';

const entryClear = z.object({
  kind: z.string(),
  groupID: z.string(),
  isAssistantOwned: z.boolean(),
});

const entryWords = z.object({
  label: z.string(),
  username: z.string().nullable(),
  sites: z.array(z.string()),
});

const entryChanged = z.object({
  isPending: z.boolean(),
  version: z.int(),
  refs: z.array(z.string()),
});

const secretClear = z.object({
  secret: z.object({ ref: z.string(), keyID: z.string().optional() }),
});

const secretPayload = z.object({
  value: z.string().optional(),
  sealed: z.object({ text: z.string() }).optional(),
});

const lockMade = z.object({ lockID: z.string() });
const sealedKey = z.object({ sealedKey: z.string() });

function collectEntries(events: readonly StagedEvent[]): ReadonlyMap<string, KeptEntry> {
  const changes = new Map(
    events
      .filter((event) => event.kind === ENTRY_KINDS.changed)
      .map((event) => [event.subjectID, entryChanged.parse(event.clear)]),
  );

  const keys = new Map(
    events
      .filter((event) => event.kind === LOCK_KINDS.made)
      .map((event) => [
        lockMade.parse(event.clear).lockID,
        sealedKey.parse(event.payload).sealedKey,
      ]),
  );

  const values = new Map(
    events
      .filter((event) => event.kind === SECRET_STORED)
      .map((event) => {
        const secret = secretClear.parse(event.clear).secret;
        const payload = secretPayload.parse(event.payload);

        return [
          secret.ref,
          {
            value: payload.value ?? payload.sealed?.text ?? '',
            key: keys.get(secret.keyID ?? '') ?? null,
          },
        ] as const;
      }),
  );

  return new Map(
    events
      .filter((event) => event.kind === ENTRY_KINDS.added)
      .map((event) => {
        const change = changes.get(event.subjectID);

        const live =
          event.payload === null || change === undefined
            ? null
            : {
                ...entryWords.parse(event.payload),
                isPending: change.isPending,
                version: change.version,
                values: change.refs.map((ref) => values.get(ref) ?? { value: '', key: null }),
              };

        return [
          event.subjectID,
          { ...entryClear.parse(event.clear), shortID: event.shortID, live },
        ] as const;
      }),
  );
}
