// All that a script finds beyond plain JavaScript, and the functions that the host drives it with. The
// host gets strings alone, so nothing of the script's is ever a live value outside the engine.
export const PRELUDE = `(planText) => {
  const { stringify, parse } = JSON;
  const { functions, seed } = parse(planText);
  const asked = [];
  const open = new Map();
  const counts = new Map();
  const state = { end: null };

  let random = 2166136261;
  for (const letter of seed) random = Math.imul(random ^ letter.codePointAt(0), 16777619);
  Math.random = () => {
    random = (random + 0x6d2b79f5) | 0;
    let mixed = Math.imul(random ^ (random >>> 15), 1 | random);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };

  globalThis.console = Object.fromEntries(
    ['log', 'info', 'debug', 'warn', 'error', 'trace', 'table', 'dir'].map((name) => [name, () => {}]),
  );

  const ask = (operation, input) => {
    const count = (counts.get(operation) ?? 0) + 1;
    const text = stringify(input ?? {}) ?? '{}';
    counts.set(operation, count);
    return new Promise((resolve, reject) => {
      open.set(operation + '#' + count, { resolve, reject });
      asked.push({ operation, count, input: parse(text) });
    });
  };

  const nixie = {};

  for (const { operation, area, name } of functions) {
    (nixie[area] ??= {})[name] = (input) => ask(operation, input);
  }

  return {
    takeAsked: () => stringify(asked.splice(0)),
    land: (text) => {
      const { operation, count, answer } = parse(text);
      const key = operation + '#' + count;
      const waiting = open.get(key);
      open.delete(key);
      if (answer.ok) {
        waiting.resolve(answer.value);
        return;
      }
      const { kind, reason, refusal } = answer;
      const error = new Error(reason);
      waiting.reject(Object.assign(error, { kind, operation, ...(refusal === undefined ? {} : { refusal }) }));
    },
    watch: (script) => {
      script(nixie).then(
        (value) => { state.end = { kind: 'returned', value: value ?? null }; },
        (error) => { state.end = { kind: 'threw', reason: describe(error) }; },
      );
    },
    end: () => {
      try { return stringify(state.end); }
      catch (error) { return stringify({ kind: 'threw', reason: describe(error) }); }
    },
  };

  function describe(error) {
    try {
      const isAnswer = error instanceof Error && typeof error.operation === 'string';
      return isAnswer ? error.operation + ' ' + error.kind + ': ' + error.message : String(error);
    } catch {
      return 'it threw something that has no words';
    }
  }
}`;
