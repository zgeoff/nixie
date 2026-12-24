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

test('it gives each function once, with the line it is first called on', () => {
  const code =
    'const a = 1;\nawait nixie.beds.read();\nawait nixie.letters.send();\nnixie.beds.read()';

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
  ['short names', 'const { beds } = nixie'],
  ['another name for an area', 'const beds = nixie.beds'],
  ['another name for nixie', 'const garden = nixie'],
  ['a function passed on', 'return ids.map(nixie.beds.read)'],
  ['a function bound', 'const read = nixie.beds.read.bind(null)'],
  ['a name worked out as it runs', 'await nixie.beds[act]()'],
  ['an area worked out as it runs', 'await nixie[area].read()'],
  ['a name in a template', 'await nixie.beds[`read`]()'],
  ['nixie passed on', 'return Object.keys(nixie)'],
  ['nixie as a short field', 'return { nixie }'],
  ['a variable named nixie', 'const nixie = { beds: 1 }'],
  ['a parameter named nixie', 'return [1].map((nixie) => nixie.beds.read())'],
  ['a cast', 'await (nixie.beds as any).read()'],
])('it refuses %s, and names the line', (_what, code) => {
  expect(pickUsedFunctions(`const one = 1;\n${code}`)).toStrictEqual({
    kind: 'refused',
    message: expect.stringMatching(/^uses nixie on line 2 .* nixie\.<area>\.<name>\(input\)/u),
  });
});

test.each([
  ['eval', "return eval('1')", /^uses eval on line 1/u],
  ['eval under another name', "const run = eval; return run('1')", /^uses eval on line 1/u],
  ['code that does not parse', 'const bed = 1;\nconst = 3;', /^does not parse on line 2/u],
  ['a brace that ends the script early', '}; globalThis.x = 1; () => {', /closing brace/u],
])('it refuses %s', (_what, code, message) => {
  expect(pickUsedFunctions(code)).toStrictEqual({
    kind: 'refused',
    message: expect.stringMatching(message),
  });
});
