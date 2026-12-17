export interface StoredRecordState {
  readonly erased: boolean;
  readonly hasKey: boolean;
  readonly hasPayload: boolean;
  readonly attachmentCount: number;
  readonly attachmentsLeft: number;
}

// The schema's checks run only on writes, so a damaged file can mark an event erased and keep its
// content, or lose an attachment row. Every read refuses such a record, so no reader sees it as
// erased or with a shorter attachment list.
export function findRecordDamage(state: StoredRecordState): string | undefined {
  if (state.erased && (state.hasKey || state.hasPayload || state.attachmentsLeft > 0)) {
    return 'it is marked erased but still holds its key, payload or attachments';
  }

  if (!state.erased && !(state.hasKey && state.hasPayload)) {
    return 'it is not erased but has no key or payload';
  }

  if (!state.erased && state.attachmentsLeft !== state.attachmentCount) {
    return `it was written with ${state.attachmentCount} attachments but ${state.attachmentsLeft} remain`;
  }

  return undefined;
}
