import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { EntryChangeForm } from './entry-change-form.tsx';

test('it starts a new press after a group edit even when you restore the selection', async () => {
  const timer = buildStubTimer();
  const stub = buildStubNixie({});

  stub.updateValueByInput('vault.edit', () => {
    timer.advance(60_000);

    return {};
  });

  const user = userEvent.setup();

  const page = render(
    <EntryChangeForm
      entry={{
        entryID: 'entry-1',
        shortID: 'acc_h4k2',
        kind: 'card',
        groupID: 'home',
        label: 'Cedar',
        username: null,
        sites: [],
        isAssistantOwned: false,
        isPending: false,
        isLocked: false,
        isForgotten: false,
        refs: [],
        warning: null,
      }}
      groups={[
        { groupID: 'home', name: 'Home', isDefault: true },
        { groupID: 'away', name: 'Away', isDefault: false },
      ]}
      onChanged={() => {}}
    />,
    { nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer } },
  );

  const group = page.getByRole('combobox');
  const save = page.getByRole('button', { name: 'Save changes' });

  await user.selectOptions(group, 'away');
  await user.click(save);
  await page.findByRole('alert');
  await user.click(save);
  await page.findByRole('alert');
  await user.selectOptions(group, 'home');
  await user.selectOptions(group, 'away');
  await user.click(save);
  await page.findByRole('alert');

  expect(stub.calls).toHaveLength(3);
  expect(stub.calls[1]).toStrictEqual(stub.calls[0]);
  expect(stub.calls[2]?.clientActionID).not.toBe(stub.calls[0]?.clientActionID);
});
