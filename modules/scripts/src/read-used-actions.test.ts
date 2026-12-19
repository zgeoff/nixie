import { expect, test } from 'bun:test';
import { readUsedActions } from './read-used-actions.ts';

test.each([
  ['behind a condition', "if (soil === 'dry') await nixie.beds.water()", ['beds.water']],
  ['in a catch', 'try { go() } catch { await nixie.letters.send({}) }', ['letters.send']],
  ['passed on', 'return ids.map(nixie.beds.read)', ['beds.read']],
  ['over some lines', 'await nixie\n  .beds\n  ?.read()', ['beds.read']],
  ['in quotes', "await nixie['beds']['read']()", ['beds.read']],
  ['twice', 'await nixie.beds.read(); await nixie.beds.read()', ['beds.read']],
  ['as an argument', 'return go(await nixie.beds.read())', ['beds.read']],
  ['only in a comment or a text', "// nixie.beds.read()\nreturn 'nixie.beds.read'", []],
  [
    'beside a field or a method of that name',
    'class Shed { nixie() {} }\nconst bed: { nixie?: number } = { nixie: 1 }; return bed.nixie',
    [],
  ],
])('it reads an action %s', (_where, code, actions) => {
  expect(readUsedActions(code)).toStrictEqual({ kind: 'read', actions });
});

test.each([
  ['short names', 'const { beds } = nixie'],
  ['another name for an area', 'const beds = nixie.beds'],
  ['another name for nixie', 'const garden = nixie'],
  ['a name worked out as it runs', 'await nixie.beds[act]()'],
  ['an area worked out as it runs', 'await nixie[area].read()'],
  ['nixie passed on', 'return Object.keys(nixie)'],
  ['nixie as a short field', 'return { nixie }'],
  ['a variable named nixie', 'const nixie = { beds: 1 }'],
  ['a parameter named nixie', 'return [1].map((nixie) => nixie.beds.read())'],
  ['a cast', 'await (nixie.beds as any).read()'],
])('it refuses %s, and names the line', (_what, code) => {
  expect(readUsedActions(`const one = 1;\n${code}`)).toStrictEqual({
    kind: 'refused',
    message: expect.stringMatching(/^uses nixie on line 2 .* nixie\.<area>\.<action>\(input\)/u),
  });
});

test.each([
  ['eval', "return eval('1')", /^uses eval on line 1/u],
  ['code that does not parse', 'const bed = 1;\nconst = 3;', /^does not parse on line 2/u],
  ['a brace that ends the script early', '}; globalThis.x = 1; () => {', /closing brace/u],
])('it refuses %s', (_what, code, message) => {
  expect(readUsedActions(code)).toStrictEqual({
    kind: 'refused',
    message: expect.stringMatching(message),
  });
});
