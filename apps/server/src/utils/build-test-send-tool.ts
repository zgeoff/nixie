import { defineTool } from '@heynixie/tools/definition';
import type { DeadlineResolution, ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

// The test build's checked send tools, one for each way an unknown outcome is settled.
export type TestSendKind = 'none' | 'keyed' | 'checked';

const toolNames: Readonly<Record<TestSendKind, string>> = {
  none: 'test.send',
  keyed: 'test.send_keyed',
  checked: 'test.send_checked',
};

export interface TestSendOptions {
  // the provider harness, which sets the deadline of a checked send
  readonly providerURL: string | null;

  // the fetch that reads the deadline from the provider harness
  readonly fetch: typeof fetch;
}

export function buildTestSendTool(
  kind: TestSendKind = 'none',
  options?: TestSendOptions,
): ToolDefinition {
  const name = toolNames[kind];
  const providerURL = options?.providerURL ?? null;
  const sendRequest = options?.fetch;

  return defineTool({
    name,
    description: 'Sends a message to a destination.',
    input: z.strictObject({ to: z.string(), body: z.string() }),
    output: z.looseObject({ delivered: z.boolean().exactOptional() }),
    declaration: {
      effects: ['send'],
      destinations: ['to'],
      amount: null,
      content: ['body'],
      results: { delivered: 'untrusted' },
    },
    execution: 'queued',
    run: () => Promise.reject(new Error(`${name} runs as an action, never inside the turn`)),
    ...(kind === 'checked' && providerURL !== null && sendRequest !== undefined
      ? { resolveDeadline: () => readDeadline(providerURL, sendRequest) }
      : {}),
  });
}

export const testSendKinds: readonly TestSendKind[] = ['none', 'keyed', 'checked'];
const deadlineSchema = z.object({ deadlineAt: z.number().nullable() });

async function readDeadline(
  providerURL: string,
  sendRequest: typeof fetch,
): Promise<DeadlineResolution> {
  const response = await sendRequest(`${providerURL}/deadline`);
  const body: unknown = await response.json();

  return { status: 'ok', deadlineAt: deadlineSchema.parse(body).deadlineAt };
}
