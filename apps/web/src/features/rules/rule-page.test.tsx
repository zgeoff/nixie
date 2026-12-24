import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { RulePage } from './rule-page.tsx';

test('it sends the edited rule against the version you opened when you press Save', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'rules.list': [
      {
        rule: 'rul_4k2p',
        item: 'rule-1',
        version: 3,
        state: 'active',
        atMs: 1_800_000_000_000,
        body: { name: 'seed orders', ruling: 'ask', effects: ['wallet.purchase'] },
        issues: [],
        words: { words: 'Ask before wallet.purchase.' },
        lastDecidedAtMs: null,
        mandateID: null,
      },
    ],
    'rules.history': [],
    'rules.change': { rule: 'rul_4k2p', version: 4 },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<RulePage rule="rul_4k2p" />, { nixie: stub.nixie });

  const draft = await rendered.findByRole('textbox', { name: 'Draft' });

  await user.clear(draft);
  await user.click(draft);

  await user.paste(
    JSON.stringify({ name: 'seed orders', ruling: 'deny', effects: ['wallet.purchase'] }),
  );

  await user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByRole('status');

  expect({
    saved: saved.textContent,
    changes: stub.calls.filter((call) => call.operation === 'rules.change'),
  }).toStrictEqual({
    saved: 'Saved as version 4.',
    changes: [
      {
        operation: 'rules.change',
        clientActionID: expect.any(String),
        input: {
          kind: 'edit',
          rule: 'rul_4k2p',
          base: 3,
          body: { name: 'seed orders', ruling: 'deny', effects: ['wallet.purchase'] },
        },
      },
    ],
  });
});
