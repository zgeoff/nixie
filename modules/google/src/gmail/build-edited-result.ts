import type { JSONObject } from '@heynixie/log/records';
import { gmailToolNames } from './gmail-tool-names';
import { replyArgumentsSchema, sendArgumentsSchema } from './send-arguments-schema';

interface EditedResult {
  readonly edited: { readonly subject: string | null; readonly text: string | null } | null;
}

// What the user wrote on the card: null for a part left as it was, and for the whole field when
// nothing changed. An edited reply gives the subject that its thread set.
export function buildEditedResult(
  tool: string,
  args: JSONObject,
  sentSubject: string,
): EditedResult | null {
  if (tool === gmailToolNames.send) {
    const parsed = sendArgumentsSchema.safeParse(args);

    return parsed.success
      ? {
          edited:
            parsed.data.edited === undefined
              ? null
              : {
                  subject: parsed.data.edited.subject ? parsed.data.subject : null,
                  text: parsed.data.edited.text ? parsed.data.text : null,
                },
        }
      : null;
  }

  if (tool === gmailToolNames.reply) {
    const parsed = replyArgumentsSchema.safeParse(args);

    return parsed.success
      ? {
          edited:
            parsed.data.edited === undefined
              ? null
              : {
                  subject: sentSubject,
                  text: parsed.data.edited.text ? parsed.data.text : null,
                },
        }
      : null;
  }

  return null;
}
