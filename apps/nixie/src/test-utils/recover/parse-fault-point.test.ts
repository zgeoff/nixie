import { expect, test } from 'bun:test';
import { parseFaultPoint } from './parse-fault-point.ts';

test.each(['before-commit', 'after-commit'] as const)(
  'it reads the moment %s and the event kind',
  (moment) => {
    expect(parseFaultPoint(`${moment}:garden.watered`)).toStrictEqual({
      name: `${moment}:garden.watered`,
      moment,
      eventKind: 'garden.watered',
    });
  },
);

test.each(['garden.watered', 'in-commit:garden.watered', 'before-commit:', 'after-commit:a.b:c'])(
  'it refuses %s and names it',
  (name) => {
    expect(() => parseFaultPoint(name)).toThrowWithMessage(
      Error,
      new RegExp(`no fault point is named ${name}: `, 'u'),
    );
  },
);
