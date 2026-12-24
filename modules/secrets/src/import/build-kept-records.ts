import type { ImportRecord } from '@heynixie/events/import';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { isTyped } from '../binding/is-typed.ts';
import { parseSites } from '../binding/parse-sites.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { SITES_KINDS } from '../service/sites-projection.ts';
import { toOwnSites } from '../service/to-own-sites.ts';
import { pickSealedSecret } from './pick-sealed-secret.ts';
import type { ImportedSecret, KeptImport } from './types.ts';

interface RecordDraft extends Pick<ImportRecord, 'kind' | 'subject'> {
  readonly clear: JsonObject;
  readonly payload: JsonObject;
}

interface KeptRecords {
  readonly refs: readonly string[];
  readonly records: readonly ImportRecord[];
}

// The start of a ref has a feature and a type, each ended by a slash, so neither may hold one.
const holderName = z.string().regex(/^[a-z][a-z0-9-]*$/u);

// The events that a running service writes as it keeps each secret. It throws for the
// first that can't come in, and names it by its label.
export function buildKeptRecords(given: KeptImport): KeptRecords {
  const drafts: RecordDraft[] = [];
  const refs: string[] = [];

  for (const secret of given.kept) {
    const holder = `${holderName.parse(secret.feature)}/${holderName.parse(secret.type)}`;
    const ref = `${holder}/${given.newID()}`;

    refs.push(ref);
    drafts.push(...buildSecretDrafts(secret, ref, given.newID));
  }

  return {
    refs,
    records: drafts.map((draft) => toImportRecord(draft, given)),
  };
}

const SECRET_SUBJECT_TYPE = 'secrets.secret';
const STORED_KIND = 'secrets.secret-stored';
const ownSites = z.record(z.string(), z.json());

function buildSecretDrafts(
  secret: ImportedSecret,
  ref: string,
  newID: () => string,
): RecordDraft[] {
  const sites = parseSites(secret.sites);

  const words = {
    label: secret.label,
    ...(secret.shortID === undefined || secret.shortID === null ? {} : { shortID: secret.shortID }),
  };

  const buildStored = (payload: JsonObject, keyID?: string): RecordDraft => ({
    kind: STORED_KIND,
    subject: { type: SECRET_SUBJECT_TYPE, id: newID() },
    clear: {
      secret: { ref, version: 1, change: 'created', ...(keyID === undefined ? {} : { keyID }) },
    },
    payload: { ...payload, ...words },
  });

  const buildSites = (own: object): RecordDraft => ({
    kind: SITES_KINDS.changed,
    subject: { type: SECRET_SUBJECT_TYPE, id: newID() },
    clear: { ref },
    payload: ownSites.parse(structuredClone(own)),
  });

  if (secret.sealed === undefined) {
    if (secret.value === '') {
      throw new SecretRefusedError(`“${secret.label}” has no value`);
    }

    return [buildStored({ value: secret.value }), buildSites({ ...toOwnSites(secret), sites })];
  }

  if (!isTyped(sites)) {
    throw new SecretRefusedError(
      `“${secret.label}” is locked, and only a secret that nixie types into a page can be`,
    );
  }

  const sealed = pickSealedSecret(secret.sealed);

  if (sealed === null) {
    throw new SecretRefusedError(
      `“${secret.label}” can’t come in, because what is sealed there can’t be read. Unlock it in the earlier nixie first.`,
    );
  }

  return [buildStored({ sealed: { ...sealed } }, secret.sealed.keyID), buildSites({ sites })];
}

function toImportRecord(draft: RecordDraft, given: KeptImport): ImportRecord {
  return {
    eventID: given.newID(),
    atMs: given.atMs,
    actorID: given.actorID,
    kind: draft.kind,
    subject: draft.subject,
    clear: draft.clear,
    content: { kind: 'present', payload: draft.payload },
  };
}
