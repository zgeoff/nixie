import type { ActionConnector } from '@heynixie/connectors/connector';
import type { ToolCall, ToolContext, ToolDefinition } from '@heynixie/tools/definition';
import type { AccountToolOptions } from './account-tool-options';
import { buildAccountAddOriginTool } from './build-account-add-origin-tool';
import { buildAccountInspectTool } from './build-account-inspect-tool';
import { buildAccountListTool } from './build-account-list-tool';
import { buildAccountRotateTool } from './build-account-rotate-tool';
import { buildAccountSignInTool } from './build-account-sign-in-tool';
import { buildAccountSignUpTool } from './build-account-sign-up-tool';
import { redactAccountOutcome, redactAccountResponse } from './redact-account-outcome';
import { runAccountAttempt } from './run-account-attempt';

export const accountQueuedToolNames = [
  'account.sign_in',
  'account.sign_up',
  'account.rotate',
  'account.add_origin',
] as const;

export interface AccountTools {
  readonly tools: readonly ToolDefinition[];

  // runs the queued tools: sign_in, sign_up, rotate and add_origin
  readonly connector: ActionConnector;
}

export type AccountToolInputs = Omit<AccountToolOptions, 'expectations'>;

// The tools that sign in to, sign up for and rotate an account of the vault, and the connector that runs their approved
// calls. They exist only while the vault is on.
export function buildAccountTools(inputs: AccountToolInputs): AccountTools {
  const options: AccountToolOptions = { ...inputs, expectations: new Map() };

  return {
    tools: [
      buildAccountListTool(options),
      buildAccountInspectTool(options),
      buildAccountSignInTool(options),
      buildAccountSignUpTool(options),
      buildAccountRotateTool(options),
      buildAccountAddOriginTool(options),
    ].map((tool) => withRedaction(options, tool)),
    connector: {
      reconcile: { kind: 'none' },
      run: async (attempt) => {
        const response = await runAccountAttempt(options, attempt);

        return redactAccountResponse(options.service.guard, response);
      },
    },
  };
}

function withRedaction(options: AccountToolOptions, tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    run: async (call: ToolCall, context: ToolContext) => {
      const outcome = await tool.run(call, context);

      return redactAccountOutcome(options.service.guard, outcome);
    },
  };
}
