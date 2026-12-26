import type { StagedFile } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { PAGE_KINDS, PAGE_SUBJECT_TYPE } from '../constants.ts';
import type { FilledField, VaultPlan, VaultWriteTx } from '../types.ts';

interface KeptPage {
  readonly staged: StagedFile;
  readonly fields: readonly FilledField[];

  // The entry whose fill failed on it, or null for a page that belongs to none.
  readonly entry: SubjectRef | null;
}

// Keeps a page for whoever takes a stubborn form apart later, out of the list of files, and returns
// the ID of its file. A forget of the entry takes it too.
export async function writePageKept(
  tx: Pick<VaultWriteTx, 'append' | 'newSubject' | 'wired'>,
  files: Pick<VaultPlan['files'], 'save'>,
  kept: KeptPage,
): Promise<string> {
  const subject = tx.newSubject(PAGE_SUBJECT_TYPE);
  const copied = kept.entry === null ? [] : [kept.entry];

  const file = await files.save(tx.wired, kept.staged, {
    copies: [subject, ...copied],
    isListed: false,
  });

  await tx.append({
    kind: PAGE_KINDS.kept,
    subject,
    copies: copied,
    clear: { fileID: file.id },
    payload: { fields: kept.fields.map((field) => ({ ...field })) },
  });

  return file.id;
}
