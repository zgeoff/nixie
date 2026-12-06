import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { gmailDeclarations } from './gmail-declarations';
import { gmailToolNames } from './gmail-tool-names';
import { makeResolveGmailInput } from './make-resolve-gmail-input';
import type { GmailDeps } from './types';

const labelNames = z.array(z.string().min(1)).max(20);

const systemLabelNote =
  'Write the system labels INBOX, UNREAD, STARRED and IMPORTANT in capitals, and any other ' +
  'name as its label shows it.';

const inputSchema = z.strictObject({
  threads: z
    .array(z.string())
    .min(1)
    .max(50)
    .describe(
      'Up to 50 thread IDs of one account, as gmail.search or gmail.read shows them, ' +
        'such as ["g4h7k2m9qa.18c2f9e7a1b3d4c5"].',
    ),
  add: labelNames.describe(
    `Up to 20 label names to add, such as ["Receipts"], or [] for none. ${systemLabelNote}`,
  ),
  remove: labelNames.describe(
    `Up to 20 label names to remove, such as ["INBOX"], or [] for none. ${systemLabelNote}`,
  ),
  connection: connectionInput.exactOptional(),
});

const outputSchema = z.strictObject({
  threads: z.array(z.string()),
  created: z.array(z.string()).nullable(),
});

// gmail.label: adds and removes labels on up to 50 threads of one connection, as a queued write.
// `add` and `remove` take user label names and the system labels INBOX, UNREAD, STARRED and
// IMPORTANT. An `add` that names a user label that does not exist makes it.
export function buildGmailLabelTool(deps: GmailDeps): ToolDefinition {
  return defineTool({
    name: gmailToolNames.label,
    description:
      'Adds and removes labels on whole threads of a connected Google account. Use it to ' +
      'archive mail, by removing INBOX, to mark it read, by removing UNREAD, or to file it. ' +
      'A label in add that does not exist is made, and running the same change twice does ' +
      "no harm. It waits for {{ owner.name }}'s review unless an allow rule covers it. The " +
      'result holds the threads and any labels it made when the change finishes within a ' +
      "few seconds, and the action's ID otherwise.",
    input: inputSchema,
    output: outputSchema,
    declaration: gmailDeclarations.label,
    execution: 'queued',
    resolveInput: makeResolveGmailInput(deps.access),
    run: () =>
      Promise.resolve({ status: 'error', message: `${gmailToolNames.label} runs only queued` }),
  });
}
