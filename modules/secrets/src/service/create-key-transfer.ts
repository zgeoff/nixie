import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import { readOwnSites } from './own-sites.ts';
import type { ServiceParts } from './service-parts.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';
import { TRANSFERRED } from './transfers-projection.ts';

interface Transfer {
  ref: string;
  from: string;
  to: string;
}

export function createKeyTransfer(
  parts: Pick<ServiceParts, 'kit' | 'stored' | 'holders' | 'getRunning'>,
  transfers: Map<string, string>,
) {
  const holders = parts.holders;
  const stored = parts.stored;
  const getRunning = parts.getRunning;

  return parts.kit.port(async (tx, move: Transfer) => {
    const ref = parseSecretRef(move.ref);

    if (
      move.from !== toHolderPrefix(ref) ||
      transfers.has(ref) ||
      move.to === move.from ||
      holders.get(move.to)?.scoped === undefined ||
      holders.get(move.to)?.signIn !== undefined
    ) {
      throw new SecretRefusedError('The key does not belong to the expected holder.');
    }

    const heads = await stored.list(tx);
    const removed = await stored.listWithdrawn(tx);

    const kept = heads.find((head) => head.ref === ref);

    if (kept === undefined || removed.includes(ref)) {
      return null;
    }

    const own = await readOwnSites(tx, ref);

    if (
      kept.keyID !== null ||
      kept.isKeyPair ||
      own.kind === 'lost' ||
      (own.kind === 'own' &&
        (own.signIn !== undefined || (own.sites !== undefined && 'approvedByAction' in own.sites)))
    ) {
      throw new SecretRefusedError('Only an identifiable pasted key can move.');
    }

    await tx.append({
      kind: TRANSFERRED,
      subject: tx.newSubject('secrets.secret'),
      clear: { ...move },
    });

    tx.afterCommit(() => {
      transfers.set(ref, move.to);

      getRunning().door.cut(ref);
    });

    // A default of the old holder says nothing about its approved sites today.
    return { sites: own.kind === 'own' ? (own.sites ?? null) : null };
  });
}
