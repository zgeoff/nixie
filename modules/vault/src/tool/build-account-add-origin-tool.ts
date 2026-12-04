import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { accountInputSchema } from './account-input-schema';
import type { AccountToolOptions } from './account-tool-options';
import { prepareAccountCall } from './prepare-account-call';
import { refuseAccount } from './refuse-account';

const addOriginArguments = z.object({ tab: z.string().min(1), account: z.string().min(1) });

// Adds the origin that a tab shows to an account, for a site that signs in on a second origin. A
// wrong origin hands the password to another site, so the call always asks.
export function buildAccountAddOriginTool(options: AccountToolOptions): ToolDefinition {
  return {
    name: 'account.add_origin',
    description:
      'Adds the origin that an open tab shows to one of your accounts, so account.sign_in may ' +
      'fill the password there. Use it when account.sign_in refused with ORIGIN_MISMATCH on a ' +
      'site that signs in on a second origin, such as login.example.org beside example.org. ' +
      'The origin is the one the tab shows now, exactly, with no wildcard. It always waits for ' +
      '{{ owner.name }}’s review, and no rule or trusted site lets it through. An origin ' +
      'the account holds already is refused with ORIGIN_KNOWN.',
    input: {
      type: 'object',
      properties: {
        tab: accountInputSchema.tab,
        account: accountInputSchema.account,
      },
      required: ['tab', 'account'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        account: { type: 'string' },
        origins: { type: 'array', items: { type: 'string' } },
        refused: { type: 'object' },
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['account_origin'],
      destinations: [],
      requiresDestination: true,
      amount: null,
      content: [],
      results: { account: 'owner_data', origins: 'owner_data', refused: 'untrusted' },
    },
    execution: 'queued',
    prepare: (input, context) => {
      const parsed = addOriginArguments.parse(input);

      return prepareAccountCall(options, {
        tool: 'account.add_origin',
        input,
        run: context.run,
        tab: parsed.tab,
        account: parsed.account,
        isNewOrigin: true,
      });
    },
    run: () =>
      Promise.resolve({
        status: 'ok',
        ...refuseAccount('QUEUED_ONLY', 'account.add_origin runs only queued'),
      }),
  };
}
