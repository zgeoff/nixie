import type { JSONObject } from '@heynixie/log/records';
import { gmailToolNames } from './gmail-tool-names';
import { replyArgumentsSchema, sendArgumentsSchema } from './send-arguments-schema';

// The final subject and text when the user edited the mail on its card, null otherwise. A reply's
// subject comes from the thread, so it stays null there. A tool whose result has no such field, and
// arguments that are unreadable, give null in place of the whole result part.
export function buildEditedResult(
  tool: string,
  args: JSONObject,
): { readonly edited: { readonly subject: string | null; readonly text: string } | null } | null {
  if (tool === gmailToolNames.send) {
    const parsed = sendArgumentsSchema.safeParse(args);

    return parsed.success
      ? {
          edited:
            parsed.data.edited === true
              ? { subject: parsed.data.subject, text: parsed.data.text }
              : null,
        }
      : null;
  }

  if (tool === gmailToolNames.reply) {
    const parsed = replyArgumentsSchema.safeParse(args);

    return parsed.success
      ? { edited: parsed.data.edited === true ? { subject: null, text: parsed.data.text } : null }
      : null;
  }

  return null;
}
