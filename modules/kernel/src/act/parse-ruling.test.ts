import { expect, test } from 'bun:test';
import type { Ruling } from '../types.ts';
import { parseRuling } from './parse-ruling.ts';
import type { PolicyFault } from './types.ts';

test.each([
  [
    'an allow',
    { kind: 'allow', reason: { text: 'the gardener may water', credits: [] } },
    { kind: 'allow', reason: { text: 'the gardener may water', credits: [] } },
  ],
  [
    'an allow with no reason',
    { kind: 'allow' },
    { kind: 'allow', reason: { text: 'the policy allowed it', credits: [] } },
  ],
  [
    'a deny',
    { kind: 'deny', reason: { text: 'too late', credits: [] } },
    { kind: 'deny', reason: { text: 'too late', credits: [] } },
  ],
  [
    'a deny that better evidence may lift',
    { kind: 'deny', reason: { text: 'come back in person', credits: [] }, canRetry: true },
    { kind: 'deny', reason: { text: 'come back in person', credits: [] }, canRetry: true },
  ],
  [
    'a deny whose canRetry is not true',
    { kind: 'deny', reason: { text: 'too late', credits: [] }, canRetry: 'yes' },
    { kind: 'deny', reason: { text: 'too late', credits: [] } },
  ],
  [
    'an ask with an expiry',
    { kind: 'ask', reason: { text: 'ask first', credits: [] }, expiresAtMs: 5000 },
    { kind: 'ask', reason: { text: 'ask first', credits: [] }, expiresAtMs: 5000 },
  ],
  [
    'a deny with a detail',
    {
      kind: 'deny',
      reason: { text: 'come back in person', credits: [], detail: { needs: 'presence' } },
    },
    {
      kind: 'deny',
      reason: { text: 'come back in person', credits: [], detail: { needs: 'presence' } },
    },
  ],
  [
    'a deny with a detail that is not plain data',
    { kind: 'deny', reason: { text: 'come back in person', credits: [], detail: new Date(0) } },
    { kind: 'deny', reason: { text: 'come back in person', credits: [] } },
  ],
  [
    'an ask with a fractional expiry',
    { kind: 'ask', reason: { text: 'ask first', credits: [] }, expiresAtMs: 1.5 },
    { kind: 'ask', reason: { text: 'ask first', credits: [] } },
  ],
  [
    'an ask with no reason',
    { kind: 'ask' },
    { kind: 'ask', reason: { text: 'the policy gave no reason', credits: [] } },
  ],
  [
    'a deny with a blank reason',
    { kind: 'deny', reason: { text: '  ', credits: [] } },
    { kind: 'deny', reason: { text: 'the policy gave no reason', credits: [] } },
  ],
  [
    'a reason with one good and one broken credit',
    {
      kind: 'deny',
      reason: {
        text: 'a rule says no',
        credits: [
          { item: { type: 'rules.rule', id: 'r1' }, version: 2 },
          { item: 'r2', version: 1 },
        ],
      },
    },
    {
      kind: 'deny',
      reason: {
        text: 'a rule says no',
        credits: [{ item: { type: 'rules.rule', id: 'r1' }, version: 2 }],
      },
    },
  ],
  ['undefined', undefined, { kind: 'fault', reason: 'the policy gave no ruling' }],
  ['true', true, { kind: 'fault', reason: 'the policy gave no ruling' }],
  ['the string allow', 'allow', { kind: 'fault', reason: 'the policy gave no ruling' }],
  ['an unknown kind', { kind: 'maybe' }, { kind: 'fault', reason: 'the policy gave no ruling' }],
  ['an uppercase allow', { kind: 'ALLOW' }, { kind: 'fault', reason: 'the policy gave no ruling' }],
  [
    'a hold from the old shape',
    { kind: 'hold', reason: 'ask' },
    { kind: 'fault', reason: 'the policy gave no ruling' },
  ],
] satisfies [string, unknown, Ruling | PolicyFault][])('it reads %s', (_name, value, ruling) => {
  expect(parseRuling(value)).toStrictEqual(ruling);
});
