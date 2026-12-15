import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Query, QueryParams } from '../types.ts';

// Makes a query that starts the real Claude Code with every model request sent to a closed local
// port, and stops at the init message, so no request reaches Anthropic.
export function makeInitOnlyQuery(): Query {
  return (params) => readUntilInit(params);
}

async function* readUntilInit(params: QueryParams): ReturnType<Query> {
  const env = { ...params.options.env, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' };
  const messages = query({ prompt: params.prompt, options: { ...params.options, env } });

  for await (const message of messages) {
    yield message;

    if (message.type === 'system' && message.subtype === 'init') {
      params.options.abortController?.abort();

      return;
    }
  }
}
