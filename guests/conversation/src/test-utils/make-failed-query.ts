import { query } from '@anthropic-ai/claude-agent-sdk';

// Runs the real query, and ends its successful result as an error_during_execution result that
// carries the failure.
export function makeFailedQuery(failure: string): typeof query {
  return (params) => {
    const session = query(params);
    const read = session[Symbol.asyncIterator].bind(session);

    return Object.assign(session, {
      async *[Symbol.asyncIterator]() {
        for await (const message of { [Symbol.asyncIterator]: read }) {
          yield message.type === 'result' && message.subtype === 'success'
            ? {
                ...message,
                subtype: 'error_during_execution' as const,
                is_error: true,
                errors: [failure],
              }
            : message;
        }
      },
    });
  };
}
