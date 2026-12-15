import type { JSONObject } from '@heynixie/log/records';
import { buildSchemaParser } from '@heynixie/tools/definition';
import type { ProxyCalls } from '../call/types';
import { buildToolDeclaration } from '../declaration/build-tool-declaration';
import type { ToolForm } from '../types';
import { buildProxiedTool } from './build-proxied-tool';

// The calls of a build that only asks the registry whether it accepts the form: nothing runs.
const checkOnlyCalls: ProxyCalls = {
  resultTextChars: 100_000,
  clear: () => Promise.resolve({ kind: 'cleared', pinnedHash: null }),
  send: () => Promise.resolve({ kind: 'failed', message: 'was never called' }),
};

// Why the registry refuses the form of a tool, or null when it registers. A schema is read at its
// first parse, so each one is parsed here once and a schema that cannot work refuses the form
// before a call meets it.
export function pickFormRefusal(tool: string, form: ToolForm): string | null {
  const unreadable = [form.inputSchema, form.outputSchema].find(
    (schema) => schema !== null && !canRead(schema),
  );

  if (unreadable !== undefined) {
    return 'a schema of the form does not compile';
  }

  const declared = buildToolDeclaration({
    tool,
    pinned: form,
    pinnedHash: 'check-only',
    override: null,
    definitionsHash: '',
  });

  const built = buildProxiedTool(tool, form, checkOnlyCalls, declared);

  return built.kind === 'refused' ? built.reason : null;
}

function canRead(schema: JSONObject): boolean {
  try {
    buildSchemaParser(schema)({});

    return true;
  } catch {
    return false;
  }
}
