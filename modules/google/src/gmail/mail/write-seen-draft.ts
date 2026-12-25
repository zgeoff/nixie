import { field } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { writeSeen } from '../../items/write-seen.ts';
import type { GoogleScope } from '../../types.ts';
import type { GmailDraft } from '../../wire/gmail/create-gmail.ts';
import { DRAFT_SUBJECT_TYPE } from '../constants.ts';
import { buildDraftDigest } from './build-draft-digest.ts';
import type { DraftFacts } from './draft-facts.ts';

export interface SeenDraft {
  readonly accountID: string;
  readonly googleID: string;
  readonly raw: GmailDraft['raw'];
  readonly facts: DraftFacts;
}

const draftID = field.id(DRAFT_SUBJECT_TYPE);

// Keeps a draft whole, for its card, and returns nixie's ID of it.
export async function writeSeenDraft(
  tx: WriteTx<GoogleScope>,
  draft: SeenDraft,
  keepSeenMs: number,
) {
  const id = await writeSeen(
    tx,
    {
      type: DRAFT_SUBJECT_TYPE,
      accountID: draft.accountID,
      googleID: draft.googleID,
      version: buildDraftDigest(tx, draft.raw),
      facts: draft.facts,
    },
    keepSeenMs,
  );

  return draftID.parse(id);
}
