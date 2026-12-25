import type { Form } from '../definition/parse-form';
import type { ToolOptions } from '../types';
import { pickTool } from './pick-tool';
import { toToolName } from './to-tool-name';

interface MemoryTools {
  readonly operations: readonly string[];
  readonly dropped: readonly string[];

  // Whether the definition lists a tool that writes, for the self-notes that v1 let the task write.
  readonly canWriteOwnNotes: boolean;
}

// v1's tools that only read, of those it kept with memory. Memory read gave a task all of them.
const V1_MEMORY_READ_TOOLS = [
  'memory.recall',
  'memory.list_unused',
  'moment.find',
  'moment.read',
  'proposal.list_pending',
];

// The tools that write, which self-notes gave past those.
const V1_SELF_NOTE_TOOLS = ['memory.remember', 'memory.edit', 'memory.retopic', 'memory.retire'];

// The v2 tools that match what the memory setting let a v1 task read on top of its own list. No
// definition listed these, so one with no match is reported and refuses nothing.
export function pickMemoryTools(
  form: Pick<Form, 'memory' | 'tools'>,
  options: ToolOptions,
): MemoryTools {
  if (form.memory === 'none') {
    return { operations: [], dropped: [], canWriteOwnNotes: false };
  }

  const pairs = V1_MEMORY_READ_TOOLS.map((v1Name) => ({ v1Name, tool: pickTool(v1Name, options) }));
  const missing = pairs.filter((pair) => pair.tool === null).map((pair) => pair.v1Name);

  const listed = new Set(form.tools?.map((tool) => toToolName(tool)));

  // v1 held each write tool to self-notes unless the definition listed it by name, and v2 has no such
  // limit, so the task goes without it rather than write any memory item.
  const unheld =
    form.memory === 'self_notes'
      ? V1_SELF_NOTE_TOOLS.filter((v1Name) => !listed.has(toToolName(v1Name)))
      : [];

  return {
    operations: pairs.flatMap((pair) => pair.tool?.operation ?? []),
    dropped: [
      ...(missing.length > 0
        ? [`the tools ${missing.join(', ')}, which v1 gave with memory and v2 has no match for`]
        : []),
      ...(unheld.length > 0
        ? [
            `the tools ${unheld.join(', ')}, which v1 let write only self-notes, since in v2 they write any memory item`,
          ]
        : []),
    ],
    canWriteOwnNotes: form.memory === 'self_notes' && unheld.length < V1_SELF_NOTE_TOOLS.length,
  };
}
