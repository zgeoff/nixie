import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { AccountToolOptions } from './account-tool-options';
import { buildLockedGuardNote } from './build-locked-guard-note';
import { buildUnguardedWarning } from './build-unguarded-warning';

const nestedItemSchema = z.strictObject({
  account: z.string(),
  kind: z.enum(['password']),
  label: z.string().nullable(),
  group: z.string(),
  isLocked: z.boolean(),
  origins: z.array(z.string()),
  username: z.string().nullable(),
  state: z.enum(['pending', 'ready']),
  warning: z
    .string()
    .exactOptional()
    .describe('Set when nixie can’t keep the account’s password out of what you read.'),
});

const accountsSchema = z.array(nestedItemSchema);

const outputSchema = z.strictObject({
  accounts: accountsSchema,
});

// Lists the accounts that the vault holds for you to sign in to, with no password
export function buildAccountListTool(options: AccountToolOptions): ToolDefinition {
  return defineTool({
    name: 'account.list',
    description:
      'Lists the accounts you can sign in to, each with its ID, label, group, sign-in origins ' +
      'and username, and never a password. Use it to find the ID that account.sign_in takes. An ' +
      'account whose password is too short for nixie to redact carries a warning. A forgotten ' +
      'account is left out.',
    input: z.strictObject({}),
    output: outputSchema,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { accounts: 'owner_data' },
    },
    execution: 'direct',
    run: async () => {
      const entries = await options.service.readEntries();

      return {
        status: 'ok',
        result: {
          accounts: entries.flatMap((entry) =>
            entry.kind === 'password' && entry.state !== 'forgotten'
              ? [
                  {
                    account: entry.account,
                    kind: 'password',
                    label: entry.label,
                    group: entry.group,
                    isLocked: entry.isLocked,
                    origins: [...entry.origins],
                    username: entry.username,
                    state: entry.state,
                    ...(entry.isGuarded === false
                      ? {
                          warning: buildUnguardedWarning(options.service.guard.minChars),
                        }
                      : {}),
                    ...(entry.isGuarded === null && entry.isLocked
                      ? {
                          warning: buildLockedGuardNote(options.service.guard.minChars),
                        }
                      : {}),
                  },
                ]
              : [],
          ),
        },
      };
    },
  });
}
