import { parseReceipt } from '@heynixie/backup-set';

export interface Received {
  readonly outcome: 'published' | 'failed';
  readonly failure: string | null;
}

// What the job says of a set. A receipt that is malformed or names another set proves nothing was
// published, so the set counts as failed.
export function pickReceived(text: string, set: number): Received {
  const receipt = parseReceipt(text);

  if (receipt === null) {
    return { outcome: 'failed', failure: "the backup job's receipt is malformed" };
  }

  if (receipt.set !== set) {
    return {
      outcome: 'failed',
      failure: `the backup job's receipt names set ${String(receipt.set)}`,
    };
  }

  return receipt.outcome === 'published'
    ? { outcome: 'published', failure: null }
    : { outcome: 'failed', failure: receipt.failure };
}
