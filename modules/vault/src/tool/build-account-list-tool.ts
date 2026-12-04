import type { ToolDefinition } from '@heynixie/tools/definition';
import type { AccountToolOptions } from './account-tool-options';

// Lists the accounts that the vault holds for you to sign in to, with no password
export function buildAccountListTool(options: AccountToolOptions): ToolDefinition {
  return {
    name: 'account.list',
    description:
      'Lists the accounts you can sign in to, each with its ID, label, group, sign-in origins ' +
      'and username, and never a password. Use it to find the ID that account.sign_in takes. A ' +
      'forgotten account is left out.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: {
        accounts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              account: { type: 'string' },
              kind: { type: 'string', enum: ['password'] },
              label: { type: ['string', 'null'] },
              group: { type: 'string' },
              isLocked: { type: 'boolean' },
              origins: { type: 'array', items: { type: 'string' } },
              username: { type: ['string', 'null'] },
              state: { type: 'string', enum: ['pending', 'ready'] },
            },
            required: [
              'account',
              'kind',
              'label',
              'group',
              'isLocked',
              'origins',
              'username',
              'state',
            ],
            additionalProperties: false,
          },
        },
      },
      required: ['accounts'],
      additionalProperties: false,
    },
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
                  },
                ]
              : [],
          ),
        },
      };
    },
  };
}
