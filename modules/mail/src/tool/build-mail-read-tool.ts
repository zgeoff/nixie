import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import { z } from 'zod';
import { mailDeclarations } from '../connector/mail-declarations';
import { mailToolNames } from '../connector/mail-tool-names';
import { collectLinkTagSpans } from '../parse/collect-link-tag-spans';
import { collectMailURLs } from '../parse/collect-mail-urls';
import { renderLinkedMailText } from '../parse/render-linked-mail-text';
import { readMailFields } from '../store/read-mail-fields';
import { readMailRow } from '../store/read-mail-row';
import { writeMailMarkedRead } from '../store/write-mail-marked-read';
import type { MailContext, MailHTMLReader, StoredMailFields } from '../types';
import { mailMessageInput } from './mail-message-input';
import { renderOutsideText } from './render-outside-text';

const outputSchema = z.strictObject({
  from: z.string(),
  to: z.array(z.string()),
  toTotal: wholeNumber(),
  cc: z.array(z.string()),
  ccTotal: wholeNumber(),
  subject: z.string(),
  thread: z.string(),
  text: z.string(),
  part: wholeNumber(),
  parts: wholeNumber(),
  attachments: z.array(z.looseObject({})),
  attachmentsTotal: wholeNumber(),
});

// the most addresses of one list that a result shows, which keeps a mail sent to a crowd in bounds
const shownAddresses = 50;

// the most attachments that a result lists, whose names an outside sender chose; mail.save_attachment
// takes the number of any attachment, listed or not
const shownAttachments = 50;

// mail.read: opens one stored mail and marks it read, with its text in parts. Its sender, subject
// and text are outside content, sealed in the result as a page is. Each link in the text reads as a
// link ID of the session, which web.fetch opens.
export function buildMailReadTool(context: MailContext, reader: MailHTMLReader): ToolDefinition {
  return defineTool({
    name: mailToolNames.read,
    description:
      'Opens one mail of your own mailbox and marks it read, and returns who sent it, whom it ' +
      'went to, its subject, its thread, its text with each link as a link ID such as [L4], ' +
      'and its attachments by number, the first 50 of them when it has more. A long text comes in parts, so read another part when ' +
      'parts is more than 1. Use it after mail.list, or when a mail wakes you. To ' +
      'take an attachment, use mail.save_attachment with its number. To open a link, pass its ID as ' +
      'link to web.fetch.',
    input: z.strictObject({
      message: mailMessageInput,
      part: wholeNumber()
        .min(1)
        .exactOptional()
        .describe('The part of the text to read, from 1. Leave it out for part 1.'),
    }),
    output: outputSchema,
    declaration: mailDeclarations.read,
    execution: 'direct',
    run: async (call, toolContext) => {
      const input = call.input;

      const row = await readMailRow(context.log, input.message);

      if (row === null) {
        return {
          status: 'error',
          message: `UNKNOWN_MESSAGE: no mail has the ID ${input.message}`,
        };
      }

      const stored = await readMailFields(context, [row]);

      const fields = stored.get(row.record_sequence);

      if (fields === undefined) {
        return {
          status: 'error',
          message: `UNKNOWN_MESSAGE: the mail ${input.message} was forgotten`,
        };
      }

      const body = await readBodyText(context, reader, toolContext.run, fields);

      if (body.status === 'error') {
        return body;
      }

      const tags = await context.ports.writeLinkTags(toolContext.run, {
        urls: collectMailURLs(body.text),
        linkPathChars: context.settings.linkPathChars,
      });

      if (tags === null) {
        return {
          status: 'error',
          message: 'SESSION_ENDED: the session ended before the mail opened',
        };
      }

      const linkedText = renderLinkedMailText(body.text, tags);

      const parts = context.ports.collectParts(
        { text: linkedText, tags: collectLinkTagSpans(linkedText) },
        context.settings.textBytes,
      );

      const part = input.part ?? 1;

      if (part > parts.length) {
        return {
          status: 'error',
          message: `BAD_PART: the text has ${String(parts.length)} parts, and no part ${String(part)}`,
        };
      }

      if (row.unread === 1) {
        await writeMailMarkedRead(context, row.short_id);
      }

      const text = parts[part - 1] ?? '';

      const attachments = fields.attachments
        .slice(0, shownAttachments)
        .map((attachment, index) => ({
          attachment: index + 1,
          name: cutHeaderText(attachment.name),
          bytes: attachment.bytes,
        }));

      const from = cutHeaderText(fields.from);
      const to = fields.to.map((address) => cutHeaderText(address));
      const cc = fields.cc.map((address) => cutHeaderText(address));
      const subject = cutHeaderText(fields.subject);

      return {
        status: 'ok',
        result: {
          from: renderOutsideText(from),
          to: to.slice(0, shownAddresses).map((address) => renderOutsideText(address)),
          toTotal: fields.to.length,
          cc: cc.slice(0, shownAddresses).map((address) => renderOutsideText(address)),
          ccTotal: fields.cc.length,
          subject: renderOutsideText(subject),
          thread: row.thread_short_id,
          text: renderOutsideText(text),
          part,
          parts: parts.length,
          attachments: attachments.map((attachment) => ({
            ...attachment,
            name: renderOutsideText(attachment.name),
          })),
          attachmentsTotal: fields.attachments.length,
        },
        record: {
          from,
          to,
          cc,
          subject,
          thread: row.thread_short_id,
          text,
          part,
          parts: parts.length,
          attachments,
          attachmentsTotal: fields.attachments.length,
        },
      };
    },
  });
}

// room beside the text for any link tag, which a text part never holds less than
const linkTagHeadroomBytes = 1024;
const truncatedMailLine = '[the rest of the mail could not be read]';

type BodyText =
  | { readonly status: 'ok'; readonly text: string }
  | { readonly status: 'error'; readonly message: string };

// The text of a mail's body. A mail that holds HTML has the sandbox read it, and each link of it
// takes a link ID of the session, so no address of a link reaches the model. A mail whose HTML the
// sandbox cannot read keeps its plain text, when it has some.
async function readBodyText(
  context: MailContext,
  reader: MailHTMLReader,
  run: ToolRun,
  fields: StoredMailFields,
): Promise<BodyText> {
  if (fields.html === '') {
    return { status: 'ok', text: fields.text };
  }

  const reply = await reader.readHTML(fields.html);

  if (reply.kind !== 'page' || reply.text === null) {
    const reason = reply.kind === 'failed' || reply.kind === 'refused' ? reply.reason : 'no text';

    context.logEvent('mail.html_unreadable', { reason });

    if (fields.text !== '') {
      return { status: 'ok', text: fields.text };
    }

    return {
      status: 'error',
      message:
        'HTML_UNREADABLE: the mail has only an HTML body, and reading it failed. Try again later.',
    };
  }

  const linked = await context.ports.writeLinkedText(run, {
    text: reply.text,
    links: reply.links,
    textBytes: Buffer.byteLength(reply.text) + linkTagHeadroomBytes,
    linkPathChars: context.settings.linkPathChars,
  });

  return linked === null
    ? { status: 'error', message: 'SESSION_ENDED: the session ended before the mail opened' }
    : {
        status: 'ok',
        text: reply.isTruncated ? `${linked}\n\n${truncatedMailLine}` : linked,
      };
}

// the most characters of one address, subject or attachment name that a result shows, because every
// part of the text repeats them
const shownHeaderChars = 1000;

function cutHeaderText(text: string): string {
  if (text.length <= shownHeaderChars) {
    return text;
  }

  const keptChars = shownHeaderChars - 1;

  // a code point past the basic plane that starts at the last kept unit would lose its second half
  const end = (text.codePointAt(keptChars - 1) ?? 0) > 0xff_ff ? keptChars - 1 : keptChars;

  return `${text.slice(0, end)}…`;
}
