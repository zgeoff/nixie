import type { Feature } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { pickToolName } from '../agents/pick-tool-name.ts';

// The input of a tool that still runs, as JSON text without the fields that its operation keeps
// secret, or null when those can't be told apart. Operations can share a tool name, so it leaves out
// what any of them keeps secret. A tool with no operation, such as one of an MCP server, marks none.
export function pickRunningInput(
  features: readonly Pick<Feature, 'operations'>[],
  toolName: string,
  input: string,
): string | null {
  const secretFields = features.flatMap((feature) =>
    Object.entries(feature.operations)
      .filter(([name]) => name === toolName || pickToolName(name, feature.operations) === toolName)
      .flatMap(([, operation]) => operation.secret?.input ?? []),
  );

  if (secretFields.length === 0) {
    return input;
  }

  const fields = parseFields(input);

  // A field whose own name holds a known secret comes with another name, which no operation gives, so
  // nothing tells whether it is one to leave out.
  return fields === null || !Object.keys(fields).every((name) => /^\w+$/u.test(name))
    ? null
    : JSON.stringify(
        Object.fromEntries(Object.entries(fields).filter(([name]) => !secretFields.includes(name))),
      );
}

function parseFields(input: string): Readonly<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(input);

    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
