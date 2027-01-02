import { expect, test } from 'bun:test';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useKeptFocus } from './use-kept-focus.ts';

function setupTest() {
  const page = render(null);

  renderHook(() => {
    useKeptFocus({ current: page.container });
  });

  return { user: userEvent.setup(), page };
}

test.each([
  { place: 'after', press: 'Peas', left: ['Beans', 'Leeks'], next: 'Leeks' },
  { place: 'before, with none after', press: 'Leeks', left: ['Beans', 'Peas'], next: 'Peas' },
  {
    place: 'further on, with its neighbour gone too',
    press: 'Beans',
    left: ['Leeks'],
    next: 'Leeks',
  },
])('it moves the focus to the nearest control $place', async (row) => {
  const ctx = setupTest();

  ctx.page.rerender(['Beans', 'Peas', 'Leeks'].map((bed) => <button key={bed}>{bed}</button>));

  await ctx.user.click(ctx.page.getByRole('button', { name: row.press }));

  ctx.page.rerender(row.left.map((bed) => <button key={bed}>{bed}</button>));

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: row.next })).toHaveFocus();
  });
});

test('it skips a control that is off', async () => {
  const ctx = setupTest();

  ctx.page.rerender(
    <>
      <button type="button">Beans</button>
      <p>
        <button type="button">Peas</button>
      </p>
      <button disabled type="button">
        Water
      </button>
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Peas' }));

  ctx.page.rerender(
    <>
      <button type="button">Beans</button>
      <p />
      <button disabled type="button">
        Water
      </button>
    </>,
  );

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Beans' })).toHaveFocus();
  });
});

test('it follows a control that moves to another list', async () => {
  const ctx = setupTest();

  const mark = (
    <button data-focus-key="peas" type="button">
      Mark peas
    </button>
  );

  ctx.page.rerender(
    <>
      <p>{mark}</p>
      <button type="button">Leeks</button>
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Mark peas' }));

  ctx.page.rerender(
    <>
      <section>{mark}</section>
      <button type="button">Leeks</button>
    </>,
  );

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Mark peas' })).toHaveFocus();
  });
});

test('it leaves the focus where the person moved it', async () => {
  const ctx = setupTest();
  const shed = <button type="button">Shed</button>;

  ctx.page.rerender(
    <>
      <p>
        <button type="button">Peas</button>
      </p>
      {shed}
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Peas' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Shed' }));

  ctx.page.rerender(
    <>
      <p />
      {shed}
    </>,
  );

  await act(() => Promise.resolve());

  expect(ctx.page.queryByRole('button', { name: 'Peas' })).toBeNull();
  expect(ctx.page.getByRole('button', { name: 'Shed' })).toHaveFocus();
});

test('it stays inside the part of the page that the control stood in', async () => {
  const ctx = setupTest();
  const rake = <button type="button">Rake</button>;
  const shed = <button type="button">Shed</button>;

  ctx.page.rerender(
    <>
      <div>
        {rake}
        <p>
          <button type="button">Peas</button>
        </p>
      </div>
      {shed}
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Peas' }));

  ctx.page.rerender(
    <>
      <div>
        {rake}
        <p />
      </div>
      {shed}
    </>,
  );

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Rake' })).toHaveFocus();
  });
});

test('it gives the focus to the control that takes the place of the one that went', async () => {
  const ctx = setupTest();
  const shed = <button type="button">Shed</button>;

  ctx.page.rerender(
    <>
      <p>
        <button type="button">Dig</button>
      </p>
      {shed}
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Dig' }));

  ctx.page.rerender(
    <>
      <p>
        <a href="/plan">Plan</a>
      </p>
      {shed}
    </>,
  );

  await waitFor(() => {
    expect(ctx.page.getByRole('link', { name: 'Plan' })).toHaveFocus();
  });
});

test("it gives the focus to the page's heading when the area holds no other control", async () => {
  const ctx = setupTest();
  const title = <h1>Beds</h1>;

  ctx.page.rerender(
    <>
      {title}
      <button type="button">Dig</button>
    </>,
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Dig' }));

  ctx.page.rerender(title);

  await waitFor(() => {
    expect(ctx.page.getByRole('heading', { name: 'Beds' })).toHaveFocus();
  });
});
