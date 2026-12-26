import { isRecord } from '@zgeoff/std';
import { toBareName } from '../tools/to-bare-name';
import type { AccountPin, V1TaskSource } from '../types';
import type { Form } from './parse-form';
import { toTexts } from './to-texts';

const GOOGLE_TOOL = /^(?:gmail|calendar|drive)\./u;

// The accounts that v1 held each tool of the task to. A tool of Google that v1 held to none in particular
// used any, and counts once another tool is held. It is empty for a task that v1 held to nothing.
export function collectAccountPins(
  form: Pick<Form, 'stored' | 'tools'>,
  connections: V1TaskSource['connections'],
): AccountPin[] {
  const stored = form.stored['connections'];
  const held = isRecord(stored) ? Object.entries(stored) : [];

  if (held.length === 0) {
    return [];
  }

  const heldTools = new Set(held.map(([tool]) => toAccountTool(tool)));

  const free = (form.tools ?? [])
    .map((tool) => toAccountTool(tool))
    .filter((tool) => GOOGLE_TOOL.test(tool) && !heldTools.has(tool));

  return [
    ...held.map(([tool, shortIDs]) => ({
      tool,
      accounts: toTexts(shortIDs).map((shortID) => ({
        shortID,
        accountID: connections.find((row) => row.short_id === shortID)?.connection_id ?? null,
      })),
    })),
    ...free.map((tool) => ({ tool, accounts: null })),
  ];
}

// The SDK joins the area to the tool with an underscore. Keep the underscores in the tool itself.
function toAccountTool(name: string): string {
  return toBareName(name).replace(/^(?<area>gmail|calendar|drive)_/u, '$<area>.');
}
