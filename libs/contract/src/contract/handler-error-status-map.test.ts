import { expect, test } from 'bun:test';
import { ERROR_STATUS_MAP } from './error-status-map';
import { HANDLER_ERROR_STATUS_MAP } from './handler-error-status-map';

test('it gives each code in the status table its status', () => {
  expect(
    Object.keys(ERROR_STATUS_MAP).filter(
      (code) => HANDLER_ERROR_STATUS_MAP[code] !== ERROR_STATUS_MAP[code],
    ),
  ).toStrictEqual([]);
});

test('it gives a code that the status table leaves out 500, as an own property', () => {
  expect([
    Object.hasOwn(HANDLER_ERROR_STATUS_MAP, 'WILTED'),
    HANDLER_ERROR_STATUS_MAP['WILTED'],
  ]).toStrictEqual([true, 500]);
});

test('it gives a code that names an object method 500', () => {
  expect(Reflect.get(HANDLER_ERROR_STATUS_MAP, 'toString')).toBe(500);
});
