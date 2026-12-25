import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AddSkill } from './add-skill.tsx';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';

function setupTest() {
  return {
    stub: buildStubNixie({
      'skills.write': { kind: 'applied', name: 'tides', version: 'v-tides' },
    }),
    user: userEvent.setup(),
    buildFile: (path: string, content: string) => {
      const file = new File([content], path.split('/').at(-1) ?? path);

      Object.defineProperty(file, 'webkitRelativePath', { value: path });

      return file;
    },
  };
}

test('it adds a skill from a folder, named after the folder', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/SKILL.md', 'Read the table.'),
    ctx.buildFile('tides/tables/north.md', 'High at noon.'),
  ]);

  await rendered.findByDisplayValue('tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  const added = await rendered.findByRole('status');

  expect({ added: added.textContent, calls: ctx.stub.calls }).toStrictEqual({
    added: 'Added tides.',
    calls: [
      {
        operation: 'skills.write',
        clientActionID: expect.any(String),
        input: {
          name: 'tides',
          files: [
            { path: 'SKILL.md', text: 'Read the table.' },
            { path: 'tables/north.md', text: 'High at noon.' },
          ],
        },
      },
    ],
  });
});

test('it adds a folder that holds a dot-file without that file, and says so', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/.gitignore', '*.log'),
    ctx.buildFile('tides/SKILL.md', 'Read the table.'),
  ]);

  const said = await rendered.findByText(/\.gitignore/u);

  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await rendered.findByText('Added tides.');

  expect({ said: said.textContent, calls: ctx.stub.calls }).toStrictEqual({
    said: 'A skill takes no file or folder whose name starts with a dot, so .gitignore is left out.',
    calls: [
      {
        operation: 'skills.write',
        clientActionID: expect.any(String),
        input: { name: 'tides', files: [{ path: 'SKILL.md', text: 'Read the table.' }] },
      },
    ],
  });
});

test('it shows every problem that nixie finds, and keeps your text', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'refused', problems: ['SKILL.md: no name', 'SKILL.md: no description'] },
  });

  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text of SKILL.md' }), 'Read it.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'Nothing was saved. Fix these first:SKILL.md: no nameSKILL.md: no description',
  );

  expect(rendered.getByRole('textbox', { name: 'Text of SKILL.md' })).toHaveValue('Read it.');
});

test('it asks before it replaces a skill of the same name, and names the version it replaces', async () => {
  const ctx = setupTest();

  const rendered = render(
    <AddSkill skills={[buildMockListedSkill({ name: 'tides', version: 'v-old' })]} />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  const callsBefore = ctx.stub.calls.length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Replace it' }));
  await rendered.findByRole('status');

  expect({ callsBefore, calls: ctx.stub.calls }).toStrictEqual({
    callsBefore: 0,
    calls: [
      {
        operation: 'skills.write',
        clientActionID: expect.any(String),
        input: { name: 'tides', version: 'v-old', files: [{ path: 'SKILL.md', text: '' }] },
      },
    ],
  });
});

test('it asks again when a skill of the name came after the page read the list', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', name: 'tides', version: 'v-new' },
  });

  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await rendered.findByRole('group', { name: 'Replace the skill' });

  ctx.stub.updateValue('skills.write', { kind: 'applied', name: 'tides', version: 'v-tides' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Replace it' }));
  await rendered.findByRole('status');

  expect(ctx.stub.calls.at(-1)).toMatchObject({ input: { name: 'tides', version: 'v-new' } });
});

test('it says so when the skill you meant to replace is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', name: 'tides', version: null },
  });

  const rendered = render(
    <AddSkill skills={[buildMockListedSkill({ name: 'tides', version: 'v-old' })]} />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Replace it' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Your skill of this name is gone or retired now');
});

test("it adds yours beside the assistant's skill of the name without asking, and says which is in front", async () => {
  const ctx = setupTest();

  const rendered = render(
    <AddSkill
      skills={[buildMockListedSkill({ name: 'tides', layer: 'assistant', version: 'v-theirs' })]}
    />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  const added = await rendered.findByRole('status');

  expect({ added: added.textContent, input: ctx.stub.calls.at(-1)?.input }).toStrictEqual({
    added:
      "Added tides. The assistant's skill of this name stays in front of yours until you retire it.",
    input: { name: 'tides', files: [{ path: 'SKILL.md', text: '' }] },
  });
});

test('it asks about, and then writes, the name without the spaces around it', async () => {
  const ctx = setupTest();

  const rendered = render(
    <AddSkill skills={[buildMockListedSkill({ name: 'tides', version: 'v-old' })]} />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), ' tides ');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Replace it' }));
  await rendered.findByRole('status');

  expect(ctx.stub.calls).toStrictEqual([
    {
      operation: 'skills.write',
      clientActionID: expect.any(String),
      input: { name: 'tides', version: 'v-old', files: [{ path: 'SKILL.md', text: '' }] },
    },
  ]);
});
