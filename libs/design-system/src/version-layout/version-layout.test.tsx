import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { VersionLayout } from './version-layout.tsx';
import { VersionList, VersionRow } from './version-list.tsx';

function setupTest(wide: boolean) {
  const system = Object.assign(new EventTarget(), {
    matches: wide,
    media: '(min-width: 64rem)',
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
  });

  const media = spyOn(globalThis, 'matchMedia').mockReturnValue(system);

  onTestFinished(() => {
    media.mockRestore();
  });

  const choose = mock<(version: number) => void>(() => {});

  const history = (
    <>
      <VersionList>
        <VersionRow
          title={
            <button
              type="button"
              onClick={() => {
                choose(3);
              }}
            >
              Version 3
            </button>
          }
        />
        <VersionRow
          title={
            <button
              type="button"
              onClick={() => {
                choose(2);
              }}
            >
              Version 2
            </button>
          }
          selected
          when="Saturday"
        >
          Orchard club
        </VersionRow>
        <VersionRow title="Version 1 was removed." />
      </VersionList>
      <button type="button">Load older versions</button>
    </>
  );

  const page = render(
    <VersionLayout version={2} latest={3} history={history} newer={<a href="#three">Newer</a>}>
      <p>Harvest notes</p>
    </VersionLayout>,
  );

  return { system, choose, page, user: userEvent.setup() };
}

test('it opens the phone history on the selected version and closes only when you choose', async () => {
  const ctx = setupTest(false);
  const opener = ctx.page.getByRole('button', { name: 'History' });

  await ctx.user.click(opener);

  const selected = ctx.page.getByRole('button', { name: 'Version 2' });

  expect(selected).toHaveFocus();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Load older versions' }));

  expect(ctx.page.getByRole('dialog', { name: 'History' })).toBeVisible();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Version 3' }));

  expect(ctx.choose.mock.calls).toStrictEqual([[3]]);
  expect(ctx.page.queryByRole('dialog')).toBeNull();
  expect(opener).toHaveFocus();
});

test('it keeps the document in place and closes the picker on Escape and on a wider screen', async () => {
  const ctx = setupTest(false);
  const opener = ctx.page.getByRole('button', { name: 'History' });
  const words = ctx.page.getByText('Harvest notes');

  await ctx.user.click(opener);
  await ctx.user.keyboard('{Escape}');

  expect(opener).toHaveFocus();

  await ctx.user.click(opener);

  act(() => {
    ctx.system.matches = true;

    ctx.system.dispatchEvent(new Event('change'));
  });

  expect(ctx.page.queryByRole('dialog')).toBeNull();
  expect(ctx.page.getByRole('region', { name: 'History' })).toHaveTextContent('Orchard club');
  expect(ctx.page.getByText('Harvest notes')).toBe(words);
  expect(ctx.choose).not.toHaveBeenCalled();
});

test('it keeps a removed version in the desktop list and offers one step to the next version', () => {
  const ctx = setupTest(true);

  expect(ctx.page.getByRole('status')).toHaveTextContent('Version 2 of 3');
  expect(ctx.page.getByRole('link', { name: 'Newer' })).toHaveAttribute('href', '#three');
  expect(ctx.page.getAllByRole('listitem')).toHaveLength(3);
  expect(ctx.page.queryByRole('button', { name: /Version 1/u })).toBeNull();
  expect(ctx.page.queryByRole('button', { name: 'History' })).toBeNull();
});

test('it groups the version and its neighbours with History on a phone', () => {
  const ctx = setupTest(false);
  const versions = ctx.page.getByRole('group', { name: 'Versions' });

  expect(versions).toContainElement(ctx.page.getByRole('button', { name: 'History' }));
  expect(versions).toContainElement(ctx.page.getByRole('link', { name: 'Newer' }));
  expect(versions).toContainElement(ctx.page.getByRole('status'));
});
