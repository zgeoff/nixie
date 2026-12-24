import { expect, test } from 'bun:test';
import { runStageOperation } from './run-stage-operation.ts';

type Act = Parameters<typeof runStageOperation>[0]['act'];

type Result = Awaited<ReturnType<Act>>;

test.each<[string, Result, Awaited<ReturnType<typeof runStageOperation>>]>([
  [
    'a backup on its way',
    { kind: 'done', actionID: 'a-1', value: { kind: 'asked' } },
    { kind: 'staging' },
  ],
  [
    'how to turn backups on when they are off',
    { kind: 'refused', actionID: 'a-1', refusal: { code: 'off' } },
    {
      kind: 'refused',
      reason: 'off',
      detail:
        'backups are off; set NIXIE_BACKUP_DIR, and a NIXIE_BACKUP_EVERY other than off, then start nixie again',
    },
  ],
  [
    'the set that waits',
    { kind: 'refused', actionID: 'a-1', refusal: { code: 'set-waits', set: 41 } },
    {
      kind: 'refused',
      reason: 'set-waits',
      detail: 'set 41 still waits for the backup job; check that the job runs',
    },
  ],
  [
    'that a restored nixie waits for you',
    { kind: 'refused', actionID: 'a-1', refusal: { code: 'restore-waits' } },
    {
      kind: 'refused',
      reason: 'restore-waits',
      detail:
        'nixie was restored and waits for you; run nixie resume, or resume it in the web app, first. Do you want a later backup from storage instead? Restore it before you resume, as the backup guide says. Soon after you resume, nixie replaces the keys in storage, and the later backups there can never be opened again.',
    },
  ],
])('it tells the operator %s', async (_name, result, expected) => {
  const act: Act = () => Promise.resolve(result);

  const answer = await runStageOperation({ act });

  expect(answer).toStrictEqual(expected);
});
