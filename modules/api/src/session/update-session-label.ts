import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { APIContext, APITables } from '../types';
import { sessionHooks } from '../utils/session-hooks';

interface LabelInput {
  readonly sessionID: string;
  readonly label: string;
}

type LabelResult =
  | { readonly status: 'labelled'; readonly sessionID: string; readonly label: string }
  | { readonly status: 'invalid_label' }
  | { readonly status: 'not_found' };

export function updateSessionLabel(context: APIContext, input: LabelInput): Promise<LabelResult> {
  const label = normalizeLabel(input.label);

  if (label === null) {
    return Promise.resolve({ status: 'invalid_label' });
  }

  return withWriteTransaction(context.log.writer, async (tx) => {
    const db = tx.$extendTables<APITables>();

    const session = await db
      .selectFrom('identities')
      .select('identity_id')
      .where('identity_id', '=', input.sessionID)
      .where('channel', '=', 'client')
      .where('revoked_at', 'is', null)
      .executeTakeFirst();

    if (session === undefined) {
      return { status: 'not_found' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'session.labelled',
        definitions: context.definitions(),
        payload: { identityID: input.sessionID },
        erasable: { label },
      },
    ]);

    await db
      .updateTable('identities')
      .set({ label })
      .where('identity_id', '=', input.sessionID)
      .execute();

    for (const hook of sessionHooks.list()) {
      await hook.onLabelled?.(tx, { identityID: input.sessionID, label }, context.clock.now());
    }

    return { status: 'labelled', sessionID: input.sessionID, label };
  });
}

const maxLabelLength = 100;

function normalizeLabel(label: string): string | null {
  const normalized = label.replaceAll(/\s+/gu, ' ').trim();

  return normalized.length === 0 || normalized.length > maxLabelLength ? null : normalized;
}
