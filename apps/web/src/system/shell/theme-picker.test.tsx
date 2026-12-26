import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ThemePicker } from './theme-picker.tsx';

function setupTest() {
  // a system whose theme the test changes, as a phone does at sunset
  const system = Object.assign(new EventTarget(), {
    matches: false,
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
  });

  const matchMedia = spyOn(globalThis, 'matchMedia').mockReturnValue(system);

  onTestFinished(() => {
    matchMedia.mockRestore();
    globalThis.localStorage.clear();
    delete document.documentElement.dataset['theme'];
  });

  return {
    user: userEvent.setup(),
    updateSystem: (isDark: boolean) => {
      system.matches = isDark;

      act(() => {
        system.dispatchEvent(new Event('change'));
      });
    },
    readTheme: () => document.documentElement.dataset['theme'],
  };
}

test('it follows the theme of the system until you choose one', () => {
  const ctx = setupTest();
  const rendered = render(<ThemePicker />);
  const before = ctx.readTheme();

  ctx.updateSystem(true);

  expect({
    choice: rendered.getByRole('combobox', { name: 'Theme' }),
    before,
    after: ctx.readTheme(),
  }).toStrictEqual({
    choice: expect.objectContaining({ value: 'system' }),
    before: 'light',
    after: 'dark',
  });
});

test('it keeps the theme you chose when the system changes and when the page opens again', async () => {
  const ctx = setupTest();
  const first = render(<ThemePicker />);

  await ctx.user.selectOptions(first.getByRole('combobox', { name: 'Theme' }), 'Dark');

  const chosen = ctx.readTheme();

  first.unmount();
  delete document.documentElement.dataset['theme'];
  const again = render(<ThemePicker />);

  ctx.updateSystem(false);

  expect(again.getByRole('combobox', { name: 'Theme' })).toHaveValue('dark');
  expect([chosen, ctx.readTheme()]).toStrictEqual(['dark', 'dark']);
});
