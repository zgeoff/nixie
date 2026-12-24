import type { ToolOutcome, ToolSpec, ToolStep, ToolSurface, ToolUse } from '../../types.ts';

// What a scripted tool answers a use with: a fixed outcome, or one built from the use.
export type ScriptedTool = ToolSpec & {
  readonly answer: (use: ToolUse) => ToolOutcome | Promise<ToolOutcome>;

  // Offers the tool only to the threads this accepts; every thread when left out.
  readonly offers?: (step: ToolStep) => boolean;
};

export interface ScriptedSurface {
  readonly forStep: (step: ToolStep) => ToolSurface;

  // Each use the loop handed a surface, in order, without its abort signal.
  readonly uses: Omit<ToolUse, 'signal'>[];
}

// A stand-in for the distribution's tool surface: it lists the tools a thread is offered and answers
// each use from the script. An unknown tool answers as the real surface does.
export function buildScriptedSurface(scripted: readonly ScriptedTool[]): ScriptedSurface {
  const uses: Omit<ToolUse, 'signal'>[] = [];

  return {
    uses,
    forStep: (step) => {
      const offered = scripted.filter((tool) => tool.offers?.(step) ?? true);

      const answerToolUse = (use: ToolUse): Promise<ToolOutcome> => {
        const { signal: _signal, ...seen } = use;

        uses.push(seen);

        const tool = offered.find((candidate) => candidate.name === use.name);

        if (tool === undefined) {
          return Promise.resolve({
            kind: 'invalid',
            text: `You have no tool named ${use.name}.`,
            isError: true,
            sources: [],
            isPrivate: false,
          });
        }

        return Promise.resolve(tool.answer(use));
      };

      return {
        readTools: () =>
          Promise.resolve({
            loaded: offered.map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
            })),
          }),
        use: answerToolUse,
        findOperation: () => null,
      };
    },
  };
}

// A tool that saves a note and names it as the result's source, for tests of tool uses.
export function buildNoteTool(): ScriptedTool {
  return {
    name: 'notes_write',
    description: 'Writes a note.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
    answer: (use) => ({
      kind: 'done',
      text: `Saved note n1: ${JSON.stringify(use.input)}`,
      isError: false,
      sources: [{ type: 'notes.item', id: 'n1' }],
      isPrivate: false,
    }),
  };
}
