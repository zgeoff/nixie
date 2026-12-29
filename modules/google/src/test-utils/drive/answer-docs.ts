import { z } from 'zod';
import { buildFailure } from '../build-failure.ts';
import type { StandInAnswer, StandInRequest } from '../types.ts';
import type { StandInDrive, StoredFile } from './types.ts';

const DOCUMENTS = 'https://docs.googleapis.com/v1/documents/';
const documentType = 'application/vnd.google-apps.document';

export function answerDocs(drive: StandInDrive, request: StandInRequest): StandInAnswer | null {
  if (!request.address.startsWith(DOCUMENTS)) {
    return null;
  }

  const path = request.address.slice(DOCUMENTS.length);
  const isBatch = path.endsWith(':batchUpdate');
  const encodedID = isBatch ? path.slice(0, -':batchUpdate'.length) : path;
  const fileID = decodeURIComponent(encodedID);

  return {
    permission: 'drive',
    answer: () => {
      const account = request.account ?? '';
      const file = drive.listFiles(account).find((one) => one.id === fileID);

      if (file?.mimeType !== documentType || file.isTrashed) {
        return buildFailure(404, 'notFound');
      }

      if (request.method === 'GET' && !isBatch) {
        return Response.json(toDocument(file, request.query.get('includeTabsContent') === 'true'));
      }

      return request.method === 'POST' && isBatch
        ? writeBatch(drive, account, file, request.body)
        : buildFailure(404, 'notFound');
    },
  };
}

function toDocument(file: StoredFile, includeTabs: boolean) {
  const text = new TextDecoder().decode(file.bytes);

  const content = text.split('\n').map((paragraph, index) => ({
    paragraph: {
      elements: [{ textRun: { content: `${paragraph}\n`, textStyle: { bold: index === 0 } } }],
    },
  }));

  const body = { content };

  return {
    documentId: file.id,
    title: file.name,
    revisionId: file.version,
    ...(includeTabs
      ? { tabs: [{ tabProperties: { tabId: 'main', title: 'Main' }, documentTab: { body } }] }
      : { body }),
  };
}

const containsText = z.object({ text: z.string().min(1), matchCase: z.literal(true) });
const replaceAllText = z.object({ containsText, replaceText: z.string() });
const replacement = z.object({ replaceAllText });

const batch = z.object({
  requests: z.array(replacement),
  writeControl: z.object({ requiredRevisionId: z.string() }).optional(),
});

function writeBatch(
  drive: StandInDrive,
  account: string,
  file: StoredFile,
  body: string,
): Response {
  const parsed = batch.safeParse(JSON.parse(body));

  if (!parsed.success) {
    return buildFailure(400, 'badRequest');
  }

  const requiredRevisionId = parsed.data.writeControl?.requiredRevisionId;

  if (requiredRevisionId !== undefined && requiredRevisionId !== file.version) {
    return buildFailure(400, 'badRequest');
  }

  let text = drive.readText(account, file.id);

  const replies = parsed.data.requests.map((request) => {
    const change = request.replaceAllText;
    const parts = text.split(change.containsText.text);

    text = parts.join(change.replaceText);

    return { replaceAllText: { occurrencesChanged: parts.length - 1 } };
  });

  if (replies.some((reply) => reply.replaceAllText.occurrencesChanged > 0)) {
    drive.change(account, file.id, { bytes: new TextEncoder().encode(text) });
  }

  return Response.json({ documentId: file.id, replies });
}
