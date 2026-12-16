import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { CODE_KINDS, FILE_SUBJECT_TYPE, RUN_SUBJECT_TYPE } from '../constants.ts';
import { parseSendFileInput } from '../inputs/parse-send-file-input.ts';
import { pickScope } from '../state/pick-scope.ts';
import { readStoredFile } from '../state/read-stored-file.ts';
import type { ReceiveFile, SendFileInput, SendFileOutput } from '../types.ts';

// Hands the conversation a reference to a file of the caller's own scope. The send is the one way a
// task's file reaches the conversation, and forgetting the run erases the send and the reference.
export function buildSendFile(
  receiveFile: ReceiveFile,
): Operation<SendFileInput, SendFileOutput, string> {
  return operation<SendFileInput, SendFileOutput, string>({
    parse: parseSendFileInput,
    prepare: (_input, _signal, scope) => Promise.resolve(pickScope(scope.context)),
    run(tx, input, scope) {
      const read = readStoredFile(tx, scope, input.file, false);

      if (read.kind !== 'found') {
        return read;
      }

      const stored = read.stored;
      const runRef = { type: RUN_SUBJECT_TYPE, id: stored.run };

      const sent = tx.append({
        kind: CODE_KINDS.fileSent,
        subject: { type: FILE_SUBJECT_TYPE, id: stored.file },
        references: [{ role: 'copies', target: runRef }],
        payload: { name: stored.name, caption: input.caption ?? '' },
        open: { scope: 'conversation' },
      });

      const file = {
        file: stored.file,
        name: stored.name,
        bytes: stored.bytes,
        mediaType: stored.mediaType,
      };

      const received = receiveFile(tx, {
        key: `code-file-sent/${sent.eventID}`,
        text: input.caption ?? '',
        source: runRef,
        file,
      });

      if (received.kind === 'wait') {
        throw new Error(`the conversation did not take the file: ${received.reason}`);
      }

      return { kind: 'sent', run: stored.run, ...file };
    },
  });
}
