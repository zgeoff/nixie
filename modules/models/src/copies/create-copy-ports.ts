import type { HookTransactions, SentCopy } from '@heynixie/agent';
import { createContentKey, sealBytes, unsealBytes } from '@heynixie/events';
import { scrubJSON } from '@heynixie/kernel';
import type { FeatureKit, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';
import type { RequestCopies } from './create-request-copies.ts';
import { readCopyKey } from './read-copy-key.ts';
import type { CopyRead } from './types.ts';
import { writeCopyKept } from './write-copy-kept.ts';
import { writeCopyStaged } from './write-copy-staged.ts';

export interface CopyPorts {
  // For the agent's onRequestSent. It throws when the copy can't be kept.
  readonly keepCopy: (sent: SentCopy, transactions: HookTransactions) => Promise<void>;

  // The body of a copy whose read operation answered done.
  readonly readCopyBody: (
    requestID: string,
    transactions: Pick<HookTransactions, 'read'>,
  ) => Promise<CopyRead>;
}

// The bytes of the copies, which are written and read outside every transaction.
export function createCopyPorts(kit: FeatureKit<ModelsScope>, copies: RequestCopies): CopyPorts {
  const stage = kit.port(writeCopyStaged);
  const keep = kit.port(writeCopyKept);
  const readKey = kit.readPort(readCopyKey);

  return {
    keepCopy: async (sent, transactions) => {
      const requestID = sent.requestID;

      // Before the note commits, so the upkeep never takes the copy for one that a crash cut.
      copies.writing.add(requestID);

      try {
        const isStaged = await transactions.write((wired) =>
          stage(wired, requestID, copies.startsOn),
        );

        if (!isStaged) {
          return;
        }

        const body = scrubBody(sent.body, copies.scrubText);
        const key = createContentKey();

        await copies.storage.write(requestID, sealBytes(key, body, ['request', requestID]));

        const isKept = await transactions.write((wired) =>
          keep(wired, {
            requestID,
            threadID: sent.threadID,
            key,
            bytes: body.byteLength,
          }),
        );

        if (!isKept) {
          await copies.storage.remove(requestID);
        }
      } finally {
        copies.writing.delete(requestID);
      }
    },
    readCopyBody: async (requestID, transactions) => {
      const found = await transactions.read((wired) => readKey(wired, requestID));

      if (found === null || found === 'damaged') {
        return { kind: found === null ? 'missing' : 'damaged' };
      }

      const sealed = await copies.storage.read(requestID);

      // The user may have deleted the copies, or this one may have expired, while its bytes were read.
      const left = await transactions.read((wired) => readKey(wired, requestID));

      if (sealed === null || left === null) {
        return { kind: 'missing' };
      }

      const bytes = unsealCopy(requestID, found.key, sealed);

      return bytes === null
        ? { kind: 'damaged' }
        : {
            kind: 'read',
            file: { name: `request-${requestID}.json`, mediaType: 'application/json' },
            bytes,
          };
    },
  };
}

// Scrubs each value by itself, so a secret in JSON that a message quotes is found too, and what is
// left is still JSON.
function scrubBody(body: Uint8Array, scrubText: (text: string) => string): Uint8Array {
  const text = new TextDecoder().decode(body);

  const value = parseJSON(text);
  const scrubbed = value === null ? scrubText(text) : JSON.stringify(scrubJSON(value, scrubText));

  return new TextEncoder().encode(scrubbed);
}

function parseJSON(text: string): JsonValue {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    return null;
  }
}

function unsealCopy(
  requestID: string,
  key: Uint8Array,
  sealed: Uint8Array,
): Uint8Array<ArrayBuffer> | null {
  try {
    return unsealBytes(key, sealed, ['request', requestID]);
  } catch {
    return null;
  }
}
