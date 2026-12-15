import { buildStoredFile } from '@heynixie/connectors/code';
import { collectPageParts, writeLinkTags, writeLinkedText } from '@heynixie/connectors/web';
import type { Log } from '@heynixie/log/records';
import type { MailPorts } from '@heynixie/mail';
import { buildMailFileReader } from './build-mail-file-reader';

// What the mail module takes from the web tools and the code files: the link IDs of a session and
// the files of a thread.
export function buildMailPorts(log: Log): MailPorts {
  return {
    ...buildMailFileReader(log),
    buildStoredFile,
    writeLinkTags: (run, request) => writeLinkTags(log, run, request),
    writeLinkedText: (run, request) => writeLinkedText(log, run, request),
    collectParts: collectPageParts,
  };
}
