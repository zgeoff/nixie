import type { ConnectorContext } from '@heynixie/connections/connector';
import type {
  ConnectorFailure,
  PrepareRefusal,
  Prepared,
  ToolDefinition,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildFailureRefusal } from '../call/build-failure-refusal';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { buildDraftDigest } from './build-draft-digest';
import { collectAddresses } from './collect-addresses';
import { collectMessageContent } from './collect-message-content';
import { decodeHeaderWords } from './decode-header-words';
import { decodePartText } from './decode-part-text';
import { buildCardAttachment, buildCardHTML, formatCardFiles, joinCardList } from './gmail-card';
import { gmailDeclarations } from './gmail-declarations';
import { gmailToolNames } from './gmail-tool-names';
import { makeResolveGmailDraftInput } from './make-resolve-gmail-draft-input';
import { parseItemID } from './parse-item-id';
import { readCallContext } from './read-call-context';
import { readGmailDraft } from './read-gmail-draft';
import { readGmailRaw } from './read-gmail-raw';
import { readPartBytes } from './read-part-bytes';
import { sendDraftArgumentsSchema, sendDraftInputSchema } from './send-arguments-schema';
import type { GmailDeps, GmailPart } from './types';

// gmail.send_draft: sends a draft of the account. `prepare` reads the draft's recipients, subject,
// text and files, so the decision point checks each recipient and the card shows the whole mail.
export function buildGmailSendDraftTool(deps: GmailDeps): ToolDefinition {
  return {
    name: gmailToolNames.sendDraft,
    description:
      'Sends a draft of a connected Google account, such as one that gmail.draft wrote, to ' +
      'the recipients it names, and removes the draft. Use it once {{ owner.name }} is happy ' +
      "with the draft. It waits for {{ owner.name }}'s review unless an allow rule covers " +
      'each recipient. A draft that changes after the check sends nothing, so check it again. ' +
      'The result holds the sent message and its thread when the send finishes within a few ' +
      "seconds, and the action's ID otherwise. A reply to it does not wake you.",
    input: sendDraftInputSchema,
    output: {
      type: 'object',
      properties: {
        message: { type: 'string' },
        thread: { type: 'string' },
        replyRule: { type: ['string', 'null'] },
      },
      required: ['message', 'thread'],
      additionalProperties: false,
    },
    declaration: gmailDeclarations.sendDraft,
    execution: 'queued',
    resolveInput: makeResolveGmailDraftInput(deps),
    prepare: async (input): Promise<Prepared | PrepareRefusal> => {
      const parsed = sendDraftArgumentsSchema.safeParse(input);
      const itemText = input['draft'];
      const itemID = typeof itemText === 'string' ? itemText : '';
      const item = parseItemID(itemID);

      const account = await readCallContext(deps.access, input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      if (account === null || item === null) {
        return forgottenOutcome;
      }

      const read = await readGmailDraft(deps.hosts, account, item.id);

      if (read.kind !== 'draft') {
        return read.kind === 'missing'
          ? { status: 'error', message: `UNKNOWN_DRAFT: no draft has the ID ${parsed.data.draft}` }
          : buildFailureRefusal(read.failure);
      }

      // The card shows this message, so the digest the queued send carries must be this message's.
      // A draft that changed since the endpoint took its digest never reaches the owner's card.
      const raw = await readGmailRaw(deps.hosts, account, read.message.id);

      if (raw.kind === 'failed') {
        return buildFailureRefusal(raw.failure);
      }

      if (buildDraftDigest(raw.text) !== parsed.data.digest) {
        return {
          status: 'error',
          message:
            'CHANGED: the draft changed while the send was being checked, and nothing was queued',
        };
      }

      const headers = read.message.payload.headers;
      const to = collectAddresses(headers.get('to'));
      const cc = collectAddresses(headers.get('cc'));
      const bcc = collectAddresses(headers.get('bcc'));
      const content = collectMessageContent(read.message);

      if (to.length + cc.length + bcc.length === 0) {
        return { status: 'error', message: 'NO_RECIPIENT: the draft has no recipient' };
      }

      const text = await readDraftPartText(deps, account, read.message.id, content.textPart);
      const html = await readDraftPartText(deps, account, read.message.id, content.htmlPart);

      if (text.kind === 'failed') {
        return buildFailureRefusal(text.failure);
      }

      if (html.kind === 'failed') {
        return buildFailureRefusal(html.failure);
      }

      return {
        destinations: [...new Set([...to, ...cc, ...bcc])],
        attachments: [
          buildCardAttachment({
            from: account.account,
            to: joinCardList(to),
            cc: joinCardList(cc),
            bcc: joinCardList(bcc),
            subject: decodeHeaderWords(headers.get('subject') ?? ''),
            text: text.text,
            ...buildCardHTML(html.text),
            files: formatCardFiles(content.attachments),
          }),
        ],
      };
    },
    run: () =>
      Promise.resolve({ status: 'error', message: `${gmailToolNames.sendDraft} runs only queued` }),
  };
}

type DraftPartText =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'failed'; readonly failure: ConnectorFailure };

// The text of a body part of the draft, empty when the draft has no such part.
async function readDraftPartText(
  deps: GmailDeps,
  account: ConnectorContext,
  message: string,
  part: GmailPart | null,
): Promise<DraftPartText> {
  if (part === null) {
    return { kind: 'text', text: '' };
  }

  const bytes = await readPartBytes(deps.hosts, account, { message, part });

  return bytes.kind === 'failed'
    ? { kind: 'failed', failure: bytes.failure }
    : { kind: 'text', text: decodePartText(bytes.bytes, part.headers.get('content-type')) };
}
