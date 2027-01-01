import { readFile } from 'node:fs/promises';
import { openEventLog } from '@heynixie/events';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { listNixieFeatures } from '../schema/list-nixie-features.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import type { InstalledStore } from './write-installed-store.ts';

export interface StoredText {
  // Where the text is, such as the kind of an event.
  readonly name: string;
  readonly text: string;
}

const PAGE = 200;

// Everything that the store of a stopped nixie holds: the bytes of its file, and each event with its
// payload and attachments opened. sealedKinds are the kinds that hold a secret on purpose, whose
// payloads it leaves closed.
export async function readStoredTexts(
  installed: InstalledStore,
  sealedKinds: readonly string[],
): Promise<readonly StoredText[]> {
  const bytes = await readFile(installed.dataPath);

  const opened = await openInstalledStore(installed, {
    log: throwHookFailure,
    features: listNixieFeatures(),
    roles: NIXIE_ROLES,
  });

  invariant(opened.kind === 'opened', 'the store of a stopped nixie opens');

  const log = openEventLog({
    keyRing: opened.keyRing,
    ids: systemIDs,
    projections: [],
    inMemory: [],
  });

  const texts: StoredText[] = [{ name: 'the data file', text: bytes.toString('latin1') }];

  try {
    await opened.store.withReadTransaction(async (tx) => {
      let page = await log.read(tx, { limit: PAGE });

      while (page.length > 0) {
        for (const envelope of page) {
          texts.push({ name: envelope.kind, text: JSON.stringify(envelope) });

          if (!sealedKinds.includes(envelope.kind)) {
            const payload = await log.readPayload(tx, envelope.eventID);

            texts.push({ name: envelope.kind, text: JSON.stringify(payload) });

            for (const info of envelope.attachments) {
              const attachment = await log.readAttachment(tx, info.attachmentID);

              invariant(attachment.kind === 'present', 'the log kept the attachment');

              texts.push({
                name: envelope.kind,
                text: Buffer.from(attachment.bytes).toString('latin1'),
              });
            }
          }
        }

        page = await log.read(tx, { limit: PAGE, afterSeq: page.at(-1)?.seq ?? 0 });
      }
    });
  } finally {
    await opened.store.close();
  }

  return texts;
}
