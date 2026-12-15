import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runActionProposalAnswer } from '@heynixie/api';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import { seedCardEntry, startTestVault } from '@heynixie/vault/test-utils';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { entryChangeReader } from '../server/entry-change-reader';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { collectContributions } from './collect-contributions';
import { listFeaturesOn } from './list-features-on';

test('it still checks a stored payment against the card after the wallet is disabled', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'historical-payment-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const files = await writeBootFiles(directory, 'http://127.0.0.1:9', {
    config: ['vault: {}'],
    secrets: [],
  });

  const config = await loadDeploymentConfig(files.configPath);

  const selected = collectContributions(listFeaturesOn(config), config);
  const readers = entryChangeReader.collect(selected);

  const api = await startTestVault();
  const account = await seedCardEntry(api.vault.context);

  api.vault.bindCards(true);

  const proposalID = await withWriteTransaction(api.writer, (tx) =>
    writeActionProposal(tx, api.vault.context, {
      definitions: api.vault.context.definitions(),
      tool: 'wallet.pay',
      thread: 'conversation',
      callSequence: 1,
      cause: 'always_ask',
      effects: ['spend'],
      destinations: [{ value: 'paper.example.test' }],
      input: {
        tab: 'checkout',
        submit: 'buy',
        amount: { currency: 'USD', value: '4.60' },
        item: 'paper',
      },
      expectWindow: {
        account,
        origin: 'https://paper.example.test',
        entryVersion: 1,
        total: '4.60 USD',
      },
    }),
  );

  await api.vault.forgetEntry(account, () => Promise.resolve(true));

  api.vault.bindCards(false);

  const answer = await runActionProposalAnswer(
    { ...api.context, entryChangeReaders: readers },
    { answer: 'reject', proposalID, reason: null },
  );

  expect(answer).toStrictEqual({
    status: 'refused',
    code: 'CONFLICT',
    reason: 'the proposal changed since its card showed it',
  });
});
