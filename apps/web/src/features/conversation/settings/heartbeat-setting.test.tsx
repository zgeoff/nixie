import { expect, mock, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { HeartbeatSetting } from './heartbeat-setting.tsx';

function setupTest() {
  return {
    user: userEvent.setup(),
    nixie: buildStubNixie({}).nixie,
    writeHeartbeat: mock(() => Promise.resolve()),
  };
}

test('it keeps the first confirmation but never repeats it for a later interval', async () => {
  const ctx = setupTest();

  const rendered = render(
    <HeartbeatSetting minutes={null} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
    { nixie: ctx.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox'), '15{Enter}');
  await rendered.findByText('Saved.');

  rendered.rerender(
    <HeartbeatSetting minutes={15} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
  );

  expect(rendered.getByText('Saved.')).toBeVisible();

  rendered.rerender(
    <HeartbeatSetting minutes={45} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
  );

  rendered.rerender(
    <HeartbeatSetting minutes={15} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
  );

  expect(rendered.getByRole('textbox')).toHaveValue('15');
  expect(rendered.queryByText('Saved.')).toBeNull();
});

test('it clears a failed save once another device sets the heartbeat', async () => {
  const ctx = setupTest();

  ctx.writeHeartbeat.mockRejectedValueOnce(new Error('Connection closed'));

  const rendered = render(
    <HeartbeatSetting minutes={null} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
    { nixie: ctx.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox'), '15{Enter}');
  await rendered.findByRole('alert');

  rendered.rerender(
    <HeartbeatSetting minutes={45} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
  );

  expect(rendered.getByRole('textbox')).toHaveValue('45');
  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it explains the interval before editing and keeps the hint when focus leaves the field', async () => {
  const ctx = setupTest();

  const rendered = render(
    <HeartbeatSetting minutes={30} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
    { nixie: ctx.nixie },
  );

  const field = rendered.getByRole('textbox', { name: 'Minutes between heartbeats' });

  expect(field).toHaveAccessibleDescription('Wake idle agents. Clear to turn off. min');

  await ctx.user.click(field);
  await ctx.user.tab();

  expect(rendered.getByText('min')).toBeVisible();
  expect(rendered.getByText('Wake idle agents. Clear to turn off.')).toBeVisible();
});

test('it keeps the field in reach of the keyboard while it saves', async () => {
  const ctx = setupTest();

  ctx.writeHeartbeat.mockReturnValueOnce(new Promise(() => {}));

  const rendered = render(
    <HeartbeatSetting minutes={null} isCatchingUp={false} writeHeartbeat={ctx.writeHeartbeat} />,
    { nixie: ctx.nixie },
  );

  const field = rendered.getByRole('textbox');

  await ctx.user.type(field, '15{Enter}');
  await rendered.findByRole('button', { name: 'Saving…' });
  await ctx.user.keyboard('5');

  expect(field).toBeEnabled();
  expect(field).toHaveFocus();
  expect(field).toHaveValue('15');
});
