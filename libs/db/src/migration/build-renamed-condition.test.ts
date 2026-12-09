import { expect, test } from 'bun:test';
import { buildRenamedCondition } from './build-renamed-condition';

test.each([
  ['a comparison', 'definition == "a"', 'task == "a"'],
  ['a method receiver', 'definition.startsWith("a")', 'task.startsWith("a")'],
  [
    'each of two references',
    'definition == "a" || definition == "b"',
    'task == "a" || task == "b"',
  ],
  ['an index', 'args[definition] == 1', 'args[task] == 1'],
  ['a call argument', 'size(definition) > 0', 'size(task) > 0'],
  [
    'the receiver of a macro that binds the same name',
    'definition.exists(definition, definition == "a")',
    'task.exists(definition, definition == "a")',
  ],
  [
    'a macro body whose variable has another name',
    'effects.exists(x, x == definition)',
    'effects.exists(x, x == task)',
  ],
  [
    'a reference after a macro that bound the name has closed',
    'effects.all(definition, definition != "send") && definition == "a"',
    'effects.all(definition, definition != "send") && task == "a"',
  ],
  [
    'a reference after a raw string that ends in a backslash',
    String.raw`tool == r"a\" || definition == "b"`,
    String.raw`tool == r"a\" || task == "b"`,
  ],
  ['a reference beside a comment', 'definition == "a" // definition', 'task == "a" // definition'],
])('it renames the global in %s', (_title, text, expected) => {
  expect(buildRenamedCondition(text, 'definition', 'task')).toBe(expected);
});

test.each([
  ['a field', 'args.definition == "a"'],
  ['a field after spaces', 'args. definition == "a"'],
  ['a field after a comment', 'args. // the field\n definition == "a"'],
  ['the bound variable of exists', 'effects.exists(definition, definition == "send")'],
  ['the bound variable of all', 'effects.all(definition, definition != "send")'],
  ['a bound variable in parentheses', 'effects.exists(( ( definition ) ), definition == "read")'],
  [
    'the bound variable of a macro with a comment',
    'effects.exists( // the effect\n definition, definition == "send")',
  ],
  ['a double-quoted string', 'tool == "definition"'],
  ['a single-quoted string', "tool == 'definition'"],
  ['a string with an escaped quote', String.raw`tool == "a\" definition"`],
  ['a triple-quoted string', 'tool == """a " definition"""'],
  ['a triple-single-quoted string', "tool == '''a ' definition'''"],
  ['a raw string', 'tool == r"definition"'],
  ['a bytes string', 'tool == b"definition"'],
  ['a raw bytes string', "tool == br'definition'"],
  ['a longer name', 'definitions == "a" && my_definition == "b"'],
])('it leaves %s as written', (_title, text) => {
  expect(buildRenamedCondition(text, 'definition', 'task')).toBe(text);
});

test('it renames a global read beside a field of the same name', () => {
  expect(buildRenamedCondition('args.definition == definition', 'definition', 'task')).toBe(
    'args.definition == task',
  );
});
