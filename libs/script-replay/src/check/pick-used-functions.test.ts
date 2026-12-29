import { expect, test } from 'bun:test';
import { pickUsedFunctions } from './pick-used-functions.ts';

test.each([
  ['behind a condition', "if (soil === 'dry') await nixie.beds.water()"],
  ['in a catch', 'try { go() } catch { await nixie.beds.water({}) }'],
  ['over some lines', 'await nixie\n  .beds\n  ?.water()'],
  ['in quotes', "await nixie['beds']['water']()"],
  ['twice', 'await nixie.beds.water(); await nixie.beds.water()'],
  ['as an argument', 'return go(await nixie.beds.water())'],
  ['with types around it', 'const bed: string = await nixie.beds.water<string>()'],
])('it finds a function called %s', (_where, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [{ area: 'beds', name: 'water', line: 1 }],
  });
});

test('it gives each function once, with the line it is first named on', () => {
  const code =
    'const beds = nixie.beds;\nconst read = beds.read;\nawait nixie.letters.send();\nnixie.beds.read()';

  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [
      { area: 'beds', name: 'read', line: 2 },
      { area: 'letters', name: 'send', line: 3 },
    ],
  });
});

test.each([
  ['a comment or a text', "// nixie.beds.read()\nreturn 'nixie.beds.read()'"],
  [
    'a field or a method of that name',
    'class Shed { nixie() {} }\nconst bed: { nixie?: number } = { nixie: 1 }; return bed.nixie',
  ],
])('it finds nothing in %s', (_what, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({ kind: 'found', functions: [] });
});

test.each([
  ['an area destructured by name', 'const { beds } = nixie; await beds.read()'],
  ['another name for an area', 'const beds = nixie.beds; await beds.read()'],
  ['another name for nixie', 'const garden = nixie; await garden.beds.read()'],
  ['aliases in a chain', 'const garden = nixie; const beds = garden.beds; await beds.read()'],
  [
    'an alias used before its declaration',
    'const visit = () => beds.read(); const beds = nixie.beds; await visit()',
  ],
  ['a function destructured under a new name', 'const { read: look } = nixie.beds; await look()'],
  ['a nested pattern', 'const { beds: { read: look } } = nixie; await look()'],
  [
    'a pattern with a template key and a default',
    'const { [`beds`]: { read = other } } = nixie; await read()',
  ],
  ['a function passed on', 'return ids.map(nixie.beds.read)'],
  ['a function bound', 'const read = nixie.beds.read.bind(null)'],
  ['a name in a template', 'await nixie.beds[`read`]()'],
  ['a parameter named nixie', 'return [1].map((nixie) => nixie.beds.read())'],
  ['a cast', 'await (nixie.beds as any).read()'],
  ['an optional access saved as an alias', 'const beds = nixie?.beds; await beds.read()'],
])('it finds a function through %s', (_what, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [{ area: 'beds', name: 'read', line: 1 }],
  });
});

test.each([
  ['a short name for nixie', 'const garden = nixie'],
  ['a short name for an area', 'const beds = nixie.beds'],
  ['an area destructured by name', 'const { beds } = nixie'],
])('it finds no functions when the script only declares %s', (_what, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({ kind: 'found', functions: [] });
});

test('it finds each area where its alias is in scope', () => {
  const code = `
    { const patch = nixie.beds; await patch.read() }
    { const patch = nixie.orchard; await patch.read() }
  `;

  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [
      { area: 'beds', name: 'read', line: 2 },
      { area: 'orchard', name: 'read', line: 3 },
    ],
  });
});

test.each([
  [
    'a block-local array',
    'const { beds } = nixie; { const beds = []; beds.map(String); } beds.read()',
  ],
  ['a parameter', 'const beds = nixie.beds; const print = (beds) => String(beds); beds.read()'],
])('it ignores %s that shadows an area alias', (_name, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [{ area: 'beds', name: 'read', line: 1 }],
  });
});

test.each([
  [
    'the expression before the cases',
    'const beds = nixie.beds; switch (await beds.read()) { default: const beds = []; }',
  ],
  [
    'a parameter default',
    'const beds = nixie.beds; function pick(seed = beds.read()) { var beds = []; return seed; } await pick();',
  ],
])('it finds an alias used in %s', (_name, code) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'found',
    functions: [{ area: 'beds', name: 'read', line: 1 }],
  });
});

test.each([
  ['a name worked out as it runs', 'await nixie.beds[act]()'],
  ['an area worked out as it runs', 'await nixie[area].read()'],
  ['a name worked out through an alias', 'const { beds } = nixie; await beds[act]()'],
  ['a template with a substitution', `await nixie.beds[\`read\${suffix}\`]()`],
  ['an area worked out in a pattern', 'const { [area]: beds } = nixie'],
  ['the rest of an area', 'const { read, ...rest } = nixie.beds'],
  ['nixie passed on', 'return Object.keys(nixie)'],
  ['nixie as a short field', 'return { nixie }'],
  ['an alias passed on', 'const garden = nixie; return garden'],
  ['an area passed on', 'help(nixie.beds)'],
])('it refuses %s, and names the line', (_what, code) => {
  expect(pickUsedFunctions(`const one = 1;\n${code}`)).toStrictEqual({
    kind: 'refused',
    message:
      "works out the name of a tool on line 2 while it runs, so nixie can't list its tools first. Write the name out, such as nixie.beds.read",
  });
});

test.each([
  ['eval', "return eval('1')", /^uses eval on line 1/u],
  ['eval under another name', "const run = eval; return run('1')", /^uses eval on line 1/u],
  [
    'a variable named nixie',
    'const bed = 1;\nconst nixie = { beds: 1 }',
    /^does not parse on line 2/u,
  ],
  ['code that does not parse', 'const bed = 1;\nconst = 3;', /^does not parse on line 2/u],
  ['a brace that ends the script early', '}; globalThis.x = 1; () => {', /closing brace/u],
])('it refuses %s', (_what, code, message) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'refused',
    message: expect.stringMatching(message),
  });
});
