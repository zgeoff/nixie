import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { DOCS_ORIGIN } from '../constants.ts';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { collectDocText } from './collect-doc-text.ts';

interface PassageChange {
  readonly find: string;
  readonly replace: string;
  readonly all?: boolean | undefined;
}

const documentBody = z.object({
  revisionId: z.string().min(1).optional(),
  tabs: z.array(z.unknown()).min(1),
});

const replaceReply = z.object({
  replaceAllText: z.object({ occurrencesChanged: z.int().nonnegative().default(0) }),
});

const batchReply = z.object({ replies: z.array(replaceReply) });

export async function writeDocPassages(
  line: Pick<GoogleLine, 'ask'>,
  googleID: string,
  changes: readonly PassageChange[],
): Promise<number[]> {
  const url = `${DOCS_ORIGIN}/v1/documents/${encodeURIComponent(googleID)}`;

  const read = await line.ask({ url, query: { includeTabsContent: 'true' } });

  if (read.kind === 'refused') {
    throw toRefusedError(read, DOCS_ORIGIN);
  }

  const document = documentBody.safeParse(read.body);

  if (!document.success) {
    throw new SendRefusedError('Google answered with no document text that nixie can read.', {
      changed: 'nothing',
    });
  }

  const refusal = pickPassageRefusal(collectDocText(document.data.tabs), changes);

  if (refusal !== null) {
    throw new SendRefusedError(refusal, { changed: 'nothing' });
  }

  const needsRevision = changes.some((change) => change.all !== true);
  const requiredRevisionId = needsRevision ? document.data.revisionId : undefined;

  if (needsRevision && requiredRevisionId === undefined) {
    throw new SendRefusedError('Google gave no editable revision for this document.', {
      changed: 'nothing',
    });
  }

  const reply = await line.ask({
    url: `${url}:batchUpdate`,
    method: 'POST',
    json: {
      ...(requiredRevisionId === undefined ? {} : { writeControl: { requiredRevisionId } }),
      requests: changes.map((change) => ({
        replaceAllText: {
          containsText: { text: change.find, matchCase: true },
          replaceText: change.replace,
        },
      })),
    },
  });

  if (reply.kind === 'refused') {
    throw toRefusedError(reply, DOCS_ORIGIN);
  }

  const batch = batchReply.safeParse(reply.body);

  if (!batch.success || batch.data.replies.length !== changes.length) {
    throw new Error('Google did not say how many passages it changed.');
  }

  return batch.data.replies.map((result) => result.replaceAllText.occurrencesChanged);
}

function pickPassageRefusal(
  segments: readonly string[],
  changes: readonly PassageChange[],
): string | null {
  let edited = segments;

  for (const [index, change] of changes.entries()) {
    let count = 0;

    for (const text of edited) {
      const first = text.indexOf(change.find);

      if (first !== -1) {
        count += text.includes(change.find, first + 1) ? 2 : 1;
      }
    }

    if (count === 0) {
      return `Change ${String(index + 1)} found no match. Give the exact words without their Markdown formatting.`;
    }

    if (count > 1 && change.all !== true) {
      return `Change ${String(index + 1)} found several matches. Give more of the passage, or set all to true.`;
    }

    if (index + 1 < changes.length) {
      edited = edited.map((text) => text.replaceAll(change.find, () => change.replace));
    }
  }

  return null;
}
