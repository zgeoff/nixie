import { createContext, runInContext } from 'node:vm';
import type { ScriptEnd, ScriptPlan } from '../types.ts';

// What a script finds in place of a clock, chance and nixie. It has no other way out.
const PRELUDE = `
(() => {
  const { act, atMs, seed, operations } = globalThis.plan;
  delete globalThis.plan;
  const Native = Date;
  globalThis.Date = class Date extends Native {
    constructor(...args) { if (args.length === 0) super(atMs); else super(...args); }
    static now() { return atMs; }
  };
  let state = [...seed].reduce((sum, letter) => (Math.imul(sum, 31) + letter.charCodeAt(0)) | 0, 7);
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  const nixie = {};
  for (const operation of operations) {
    const [area, action] = operation.split('.');
    nixie[camel(area)] ??= {};
    nixie[camel(area)][camel(action)] = async (input = {}) => {
      const acted = JSON.parse(await act(operation, JSON.stringify(input)));
      if (acted.ok) return acted.value;
      throw Object.assign(new Error(operation + ' ' + acted.kind + ': ' + acted.reason), { kind: acted.kind });
    };
  }
  globalThis.nixie = nixie;
})();
`;

// A stand-in for the sandbox a real script runs in. It shares nixie's process and memory, so it keeps
// nothing out that means harm, and a script that never yields blocks nixie.
export async function runInProcess(plan: ScriptPlan): Promise<ScriptEnd> {
  const context = createContext({
    plan: {
      atMs: plan.atMs,
      seed: plan.seed,
      operations: plan.operations,
      act: async (operation: string, input: string) => {
        const parsed: unknown = JSON.parse(input);

        const acted = await plan.act(operation, parsed);

        return JSON.stringify(acted);
      },
    },
  });

  runInContext(PRELUDE, context);

  try {
    const body = new Bun.Transpiler({ loader: 'ts' }).transformSync(
      `export default async function script() {\n${plan.code}\n}`,
    );

    const source = body.replace('export default ', '').trim().replace(/;$/u, '');

    const returned: unknown = await runInContext(
      `(${source})().then((value) => JSON.stringify(value ?? null))`,
      context,
      { timeout: 1000 },
    );

    return { kind: 'returned', value: JSON.parse(String(returned)) };
  } catch (error) {
    return { kind: 'threw', message: error instanceof Error ? error.message : String(error) };
  }
}
