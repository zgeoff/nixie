import type { UnsentDraft, UnsentMessage } from './types.ts';

export function buildUnsentMessage(
  draft: UnsentDraft,
  sessionID: string,
  writtenAtMs: number,
  previous: readonly UnsentMessage[],
): UnsentMessage {
  const clientActionID = crypto.randomUUID();

  return {
    clientActionID,
    operation: draft.operation,
    about: draft.about,
    sessionID,
    text: draft.text,
    pasted: draft.pasted ?? [],
    zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    writtenAtMs,
    filesID: clientActionID,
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
