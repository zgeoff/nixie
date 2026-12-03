import { query } from '@anthropic-ai/claude-agent-sdk';
import { runCheckGuest } from '../../src/check/run-check-guest';

// The memory checker eval's check guest. It speaks the production check guest's frame protocol, but
// asks the model with the local Claude login in place of the broker's credential.
const writer = Bun.stdout.writer();

await runCheckGuest({
  input: Bun.stdin.stream(),
  write: async (bytes) => {
    await writer.write(bytes);
    await writer.flush();
  },
  env: process.env,
  runQuery: runLoggedInQuery,
});

process.exit(0);

function runLoggedInQuery(params: Parameters<typeof query>[0]): ReturnType<typeof query> {
  const { ANTHROPIC_API_KEY: _placeholder, ...env } = params.options?.env ?? {};

  return query({
    ...params,
    options: {
      ...params.options,
      env: { ...env, CLAUDE_CONFIG_DIR: process.env['CLAUDE_CONFIG_DIR'] },
    },
  });
}
