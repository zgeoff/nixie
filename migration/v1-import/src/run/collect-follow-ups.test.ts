import { expect, test } from 'bun:test';
import { collectFollowUps } from './collect-follow-ups.ts';

test('#collectFollowUps names the bootstrap settings, with no value, for a source with only imported tables', () => {
  expect(
    collectFollowUps([{ table: 'records', rows: 4, class: 'imported', importer: 'history' }]),
  ).toStrictEqual([
    {
      kind: 'set-bootstrap',
      names: ['NIXIE_OWNER_NAME', 'NIXIE_OWNER_ZONE', 'NIXIE_WAKE_AFTER'],
      detail: expect.any(String),
    },
    {
      kind: 'set-bootstrap',
      names: ['NIXIE_HOST_ADDRESSES', 'NIXIE_EGRESS_DENY'],
      detail: expect.stringContaining('IMP_HOST_ADDRESSES and IMP_EGRESS_DENY'),
    },
    { kind: 'unset', names: ['NIXIE_DEFINITIONS_DIR'], detail: expect.any(String) },
  ]);
});

test('#collectFollowUps asks to pair again when v1 sign-in tables hold rows', () => {
  expect(
    collectFollowUps([
      { table: 'identities', rows: 2, class: 'not-supported', feature: 'sign-in' },
      { table: 'push_subscriptions', rows: 1, class: 'not-supported', feature: 'sign-in' },
      { table: 'refusals', rows: 0, class: 'not-supported', feature: 'sign-in' },
    ]).slice(3),
  ).toStrictEqual([
    {
      kind: 'pair-again',
      tables: ['identities', 'push_subscriptions'],
      detail: expect.stringContaining('Pair each device again'),
    },
  ]);
});

test('#collectFollowUps groups the rows of each feature v2 lacks, so the source is kept for them', () => {
  expect(
    collectFollowUps([
      { table: 'mail_messages', rows: 3, class: 'no-feature-yet', feature: 'mail' },
      { table: 'mail_threads', rows: 2, class: 'no-feature-yet', feature: 'mail' },
      { table: 'places', rows: 0, class: 'no-feature-yet', feature: 'places' },
    ]).slice(3),
  ).toStrictEqual([
    {
      kind: 'keep-source',
      feature: 'mail',
      tables: ['mail_messages', 'mail_threads'],
      rows: 5,
      detail: expect.stringContaining('Keep the v1 source'),
    },
  ]);
});

test('#collectFollowUps lists lapsed rows as dropped with their reason and count, and no content', () => {
  expect(
    collectFollowUps([
      {
        table: 'enrolment_codes',
        rows: 1,
        class: 'lapsed',
        reason: 'v1 enrolment codes lapse 15 minutes after they are issued',
      },
    ]).slice(3),
  ).toStrictEqual([
    {
      kind: 'dropped',
      table: 'enrolment_codes',
      rows: 1,
      detail: 'v1 enrolment codes lapse 15 minutes after they are issued',
    },
  ]);
});
