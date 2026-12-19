// All that a script finds beyond plain JavaScript, and the three functions that the host drives it with.
// The host gets strings alone, so nothing of the script's is ever a live value outside the engine.
export const PRELUDE = `(planText) => {
  const { stringify, parse } = JSON;
  const { operations } = parse(planText);
  const asked = [];
  const open = new Map();
  const counts = new Map();
  const state = { end: null };

  const ask = (operation, input) => {
    const count = (counts.get(operation) ?? 0) + 1;
    counts.set(operation, count);
    const { promise, resolve, reject } = Promise.withResolvers();
    open.set(operation + '#' + count, { resolve, reject });
    asked.push({ operation, count, input: stringify(input ?? {}) ?? '{}' });
    return promise;
  };

  const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  const nixie = {};

  for (const operation of operations) {
    const dot = operation.indexOf('.');
    const area = camel(operation.slice(0, dot));
    const action = camel(operation.slice(dot + 1));
    (nixie[area] ??= {})[action] = (input) => ask(operation, input);
  }

  globalThis.nixie = nixie;

  return {
    takeAsked: () => stringify(asked.splice(0)),
    land: (text) => {
      const { operation, count, answer } = parse(text);
      const waiting = open.get(operation + '#' + count);
      open.delete(operation + '#' + count);
      if (answer.ok) waiting.resolve(answer.value);
      else waiting.reject(Object.assign(new Error(operation + ' ' + answer.kind + ': ' + answer.reason), { kind: answer.kind }));
    },
    watch: (script) => {
      script().then(
        (value) => { state.end = { kind: 'returned', value: value ?? null }; },
        (error) => { state.end = { kind: 'threw', message: String(error) }; },
      );
    },
    end: () => {
      try { return stringify(state.end); }
      catch (error) { return stringify({ kind: 'threw', message: String(error) }); }
    },
  };
}`;
