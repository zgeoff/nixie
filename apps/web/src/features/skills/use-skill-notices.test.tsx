import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { ShownThread } from '../../system/modules/types.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';
import { useSkillNotices } from './use-skill-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  return {
    stub,
    renderThreads: (thread: ShownThread, other: ShownThread) => {
      const Threads = (shown: ShownThread): ReactNode => {
        const notices = useSkillNotices(shown);
        const others = useSkillNotices(other);

        return (
          <>
            <section aria-label={shown.inboxIDs[0]}>{notices.render(notices.notes)}</section>
            {notices.isFailed ? <p role="alert">Unavailable</p> : null}
            <section aria-label={other.inboxIDs[0]}>{others.render(others.notes)}</section>
          </>
        );
      };

      const rendered = render(<Threads {...thread} />, { nixie: stub.nixie });

      return {
        ...rendered,
        show: (selection: ShownThread) => {
          rendered.rerender(<Threads {...selection} />);
        },
      };
    },
  };
}

test('it keeps a saved skill in the conversation when no other thread has its action', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [buildMockSkillNotice()]);

  const rendered = ctx.renderThreads(
    { inboxIDs: ['conversation'] },
    { inboxIDs: ['orchard-inbox'] },
  );

  const line = await rendered.findByRole('note');

  expect(rendered.getByRole('region', { name: 'conversation' })).toContainElement(line);
  expect(rendered.getByRole('region', { name: 'orchard-inbox' })).toBeEmptyDOMElement();
});

test('it keeps a skill saved by another thread out of the main conversation', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'second', actionID: 'atlas', name: 'mapping' }),
    buildMockSkillNotice({ changeID: 'first', actionID: 'older', name: 'tides' }),
  ]);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      pickField(input, 'actionID') === 'atlas'
        ? [
            buildMockActionRecord({
              id: 'atlas',
              cause: [{ type: 'threads.thread', id: 'field' }],
            }),
          ]
        : [],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  const rendered = ctx.renderThreads(
    { inboxIDs: ['conversation'], actionIDs: new Set(['other']) },
    { inboxIDs: ['field'], actionIDs: new Set(['atlas']) },
  );

  await rendered.findByText('Updated skill “tides”');

  expect(rendered.getByRole('region', { name: 'conversation' })).not.toHaveTextContent('mapping');

  expect(rendered.getByRole('region', { name: 'field' })).toHaveTextContent(
    'Updated skill “mapping”',
  );
});

test('it looks up only visible changes and reuses the asking inbox after changing threads', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ atMs: 50, changeID: 'second', actionID: 'atlas', name: 'mapping' }),
    buildMockSkillNotice({ atMs: 20, changeID: 'first', actionID: 'older', name: 'tides' }),
  ]);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records: [
      buildMockActionRecord({
        id: String(pickField(input, 'actionID')),
        cause: [
          { type: 'threads.thread', id: 'script' },
          { type: 'threads.thread', id: 'field' },
        ],
      }),
    ],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  const group = { inboxIDs: ['grove', 'field'], sinceMs: 50 };
  const rendered = ctx.renderThreads(group, { inboxIDs: [] });

  const lookups = () =>
    ctx.stub.calls.filter((call) => call.operation === 'kernel.activity').map((call) => call.input);

  await rendered.findByText('Updated skill “mapping”');

  expect(lookups()).toStrictEqual([{ actionID: 'atlas' }]);

  rendered.show({ ...group, sinceMs: 20 });

  await rendered.findByText('Updated skill “tides”');

  rendered.show({ inboxIDs: ['conversation'], sinceMs: 20 });

  expect(rendered.getByRole('region', { name: 'conversation' })).toBeEmptyDOMElement();

  rendered.show(group);

  await rendered.findByText('Updated skill “mapping”');

  expect(lookups()).toStrictEqual([{ actionID: 'atlas' }, { actionID: 'older' }]);
});

test('it never places a failed lookup in the main conversation as history', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [buildMockSkillNotice()]);
  ctx.stub.updateResult('kernel.activity', { kind: 'stopped', hasBegun: false });

  const rendered = ctx.renderThreads({ inboxIDs: ['conversation'] }, { inboxIDs: [] });

  await rendered.findByRole('alert');

  expect(rendered.queryByRole('note')).toBeNull();
});

test('it gives another thread only the skill changed by a call on that thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'tides', actionID: 'first', name: 'tides' }),
    buildMockSkillNotice({ changeID: 'kites', actionID: 'second', name: 'kites' }),
  ]);

  const rendered = ctx.renderThreads(
    { inboxIDs: ['orchard-inbox'], actionIDs: new Set(['second']) },
    { inboxIDs: ['garden-inbox'], actionIDs: new Set(['third']) },
  );

  const line = await rendered.findByRole('note');

  expect(line).toHaveTextContent('Updated skill “kites”');
  expect(rendered.getByRole('region', { name: 'orchard-inbox' })).toContainElement(line);
  expect(rendered.getByRole('region', { name: 'garden-inbox' })).toBeEmptyDOMElement();
});

test('it shows the skills saved in one turn in the order they were saved', async () => {
  const ctx = setupTest();

  // nixie answers the newest first, also of two saved in one millisecond.
  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'change-3', name: 'tides' }),
    buildMockSkillNotice({ changeID: 'change-2', name: 'kites' }),
  ]);

  const rendered = ctx.renderThreads(
    { inboxIDs: ['conversation'] },
    { inboxIDs: ['orchard-inbox'] },
  );

  const lines = await rendered.findAllByRole('note');

  expect(lines.map((line) => line.textContent)).toStrictEqual([
    expect.stringContaining('skill “kites”'),
    expect.stringContaining('skill “tides”'),
  ]);
});
