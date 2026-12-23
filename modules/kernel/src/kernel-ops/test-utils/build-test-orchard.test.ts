import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestOrchard } from './build-test-orchard.ts';

test.each([
  { isForgetBroken: true, failing: [{ worker: 'orchard.trees', needsRebuild: true }] },
  { isForgetBroken: false, failing: [] },
])(
  'it forgets a tree, and its projection throws only when broken: $isForgetBroken',
  async (row) => {
    const orchard = buildTestOrchard({ isForgetBroken: row.isForgetBroken });

    const host = await startTestHost({ features: [orchard] });

    const tree = await host.write(orchard, (tx) =>
      tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
    );

    await host
      .capability()
      .act('kernel.forget', { subject: { type: 'orchard.tree', id: tree.subject.id } });

    const status = await host.capability().act('kernel.status', {});

    expect(status).toMatchObject({ kind: 'done', value: { failing: row.failing } });
  },
);
