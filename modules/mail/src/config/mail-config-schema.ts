import { buildDurationSchema } from '@heynixie/clock';
import { deploymentReference } from '@heynixie/credentials';
import { z } from 'zod';

// The `mail` section of the deployment config. Without it nixie has no mailbox, and starts as it
// does today. The durations take the text that parseDuration reads, such as 30s, 5m or 2h.
export const mailConfigSchema = z
  .strictObject({
    // the assistant's own address, which its mail host serves
    address: z.email(),

    // the mail host: `memory` is the in-memory host that a test build serves, and `fastmail` reads
    // and sends through Fastmail's JMAP API
    host: z.enum(['memory', 'fastmail']).default('memory'),

    // the Fastmail API token, as a `deployment:<name>` reference to an entry in the secrets file's
    // `connector_credentials`; the `fastmail` host needs it
    credential: deploymentReference.optional(),

    // the JMAP session URL of the `fastmail` host; the adapter's own URL when unset
    session_url: z.url({ protocol: /^https$/u }).optional(),

    // how often the source reads the host
    host_poll_interval: buildDurationSchema('30s'),
  })
  .superRefine((config, issues) => {
    if (config.host === 'fastmail' && config.credential === undefined) {
      issues.addIssue({
        code: 'custom',
        path: ['credential'],
        message: 'the fastmail host needs a credential, as deployment:<name>',
      });
    }

    if (config.host === 'memory' && config.credential !== undefined) {
      issues.addIssue({
        code: 'custom',
        path: ['credential'],
        message: 'the memory host takes no credential',
      });
    }

    if (config.host === 'memory' && config.session_url !== undefined) {
      issues.addIssue({
        code: 'custom',
        path: ['session_url'],
        message: 'the memory host takes no session_url',
      });
    }
  });

export type MailConfig = z.output<typeof mailConfigSchema>;
