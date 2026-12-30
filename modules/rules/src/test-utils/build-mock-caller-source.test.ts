import { expect, test } from 'bun:test';
import { buildMockCallerSource } from './build-mock-caller-source.ts';

test('it names one caller that is no agent, with overrides on top', () => {
  expect(buildMockCallerSource({ system: [] }).system).toStrictEqual([]);
});
