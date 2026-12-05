import { logProjections, parseJSONObject } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import type { ToolOutcome } from '@heynixie/tools/definition';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { walletBudgetsProjection } from '../store/wallet-budgets-projection';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { buildWalletTools } from '../tool/build-wallet-tools';
import type { WalletContext } from '../types';

export interface TestWallet {
  readonly context: WalletContext;

  // calls a wallet tool as the conversation does
  readonly callTool: (tool: string, input: object) => Promise<ToolOutcome>;
}

// A log that holds the wallet's projections, and the wallet's tools over it with no card in the
// vault. The log's clock is the test clock.
export async function startTestWallet(): Promise<TestWallet> {
  const started = await startTestLog();

  const log = {
    ...started.log,
    projections: [...logProjections, walletBudgetsProjection, walletPurchasesProjection],
  };

  const context: WalletContext = {
    log,
    clock: started.clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  };

  const tools = new Map(
    buildWalletTools({
      context,
      budgets: {
        log,
        clock: started.clock,
        zone: 'UTC',
        definitions: context.definitions,
        builtIn: () => [],
      },
      readEntries: () => Promise.resolve([]),
    }).tools.map((tool) => [tool.name, tool]),
  );

  return {
    context,
    callTool: (name, input) => {
      const tool = tools.get(name);

      if (tool === undefined) {
        throw new Error(`the test holds no tool ${name}`);
      }

      const call = buildMockToolCall({ tool: name, input: parseJSONObject(JSON.stringify(input)) });

      return tool.run(call, buildMockToolContext());
    },
  };
}
