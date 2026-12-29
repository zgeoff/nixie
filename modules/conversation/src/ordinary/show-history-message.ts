import type { OrdinaryMessage } from './types.ts';

export function showHistoryMessage(message: OrdinaryMessage, scrubText: (text: string) => string) {
  const {
    words,
    seq: _seq,
    recipientMembershipIDs,
    sourceInboxID: _sourceInboxID,
    sourceActionID: _sourceActionID,
    ...header
  } = message;

  const text = words === null ? null : scrubText(words.text);
  const pasted = words?.pasted;
  let shownPasted = pasted;

  if (pasted !== undefined && pasted.length > 0 && text !== words?.text) {
    shownPasted =
      text === null || text.length === 0
        ? undefined
        : [{ start: 0, end: text.length, source: 'pasted' }];
  }

  return {
    ...header,
    recipientMembershipIDs: [...recipientMembershipIDs],
    text,
    ...(shownPasted === undefined ? {} : { pasted: shownPasted }),
    ...(words?.fileIDs === undefined ? {} : { fileIDs: words.fileIDs }),
    ...(words?.zone === undefined ? {} : { zone: words.zone }),
    ...(words?.writtenAtMs === undefined ? {} : { writtenAtMs: words.writtenAtMs }),
    ...(words?.session === undefined ? {} : { session: scrubText(words.session) }),
  };
}
