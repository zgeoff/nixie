import type { ToolOutcome, ToolSpec, ToolStep, ToolSurface, ToolUse } from '../../types.ts';

// What a scripted tool answers a use with: a fixed outcome, or one built from the use.
export type ScriptedTool = ToolSpec & {
  readonly answer: (use: ToolUse) => ToolOutcome | Promise<ToolOutcome>;

  // Offers the tool only to the threads this accepts; every thread when left out.
  readonly offers?: (step: ToolStep) => boolean;

  // Leaves the tool out until a result loads it. Left out, it starts loaded.
  readonly isWaiting?: true;
};

export interface ScriptedSurface {
  readonly forStep: (step: ToolStep) => ToolSurface;

  // Each use the loop handed a surface, in order, without its abort signal and the tools the model had.
  readonly uses: Omit<ToolUse, 'signal' | 'loaded'>[];
}

// A stand-in for the distribution's tool surface: it lists the tools a thread is offered and answers
// each use from the script. An unknown tool answers as the real surface does.
export function buildScriptedSurface(scripted: readonly ScriptedTool[]): ScriptedSurface {
  const uses: Omit<ToolUse, 'signal' | 'loaded'>[] = [];

  return {
    uses,
    forStep: (step) => {
      const offered = scripted.filter((tool) => tool.offers?.(step) ?? true);

      const answerToolUse = (use: ToolUse): Promise<ToolOutcome> => {
        const { signal: _signal, loaded: _loaded, ...seen } = use;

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
        has: () => true,
        readTools: (asked) => {
          const isLoaded = (tool: ScriptedTool) => !asked.canLoad || tool.isWaiting !== true;
          const later = offered.filter((tool) => !isLoaded(tool));
          const carried = later.filter((tool) => asked.carried.includes(tool.name));

          return Promise.resolve({
            loaded: offered.filter((tool) => isLoaded(tool)).map((tool) => pickSpec(tool)),
            carried: carried.map((tool) => pickSpec(tool)),
            groups:
              later.length === 0
                ? []
                : [
                    {
                      name: 'shed',
                      about: 'the tools in the shed.',
                      isFromOutside: false,
                      waiting: later
                        .filter((tool) => !carried.includes(tool))
                        .map((tool) => tool.name),
                    },
                  ],
          });
        },
        use: answerToolUse,
        findOperationName: () => null,
      };
    },
  };
}

// The tool as the model reads it.
function pickSpec(tool: ToolSpec): ToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.catalog === undefined ? {} : { catalog: tool.catalog }),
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
