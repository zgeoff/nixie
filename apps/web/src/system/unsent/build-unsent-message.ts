import type { UnsentDraft, UnsentMessage } from './types.ts';

export function buildUnsentMessage(
  draft: UnsentDraft,
  previous: readonly UnsentMessage[],
  details: Pick<UnsentMessage, 'sessionID' | 'writtenAtMs' | 'clientActionID' | 'zone'>,
): UnsentMessage {
  return {
    ...details,
    operation: draft.operation,
    about: draft.about,
    ...(draft.fields === undefined ? {} : { fields: draft.fields }),
    text: draft.text,
    pasted: draft.pasted ?? [],
    filesID: details.clientActionID,
    files: (draft.files ?? []).map((file) => ({
      name: file.name,
      mediaType: file.type,
      uploadedAs: null,
    })),
    order: Math.max(0, ...previous.map((other) => other.order)) + 1,
    isChosen: false,
    failures: 0,
    retryAtMs: null,
    refusal: null,
    hasUploadedAgain: false,
  };
}
