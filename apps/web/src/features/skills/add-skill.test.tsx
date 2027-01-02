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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/.gitignore', '*.log'),
    ctx.buildFile('tides/SKILL.md', 'Read the table.'),
  ]);

  const said = await rendered.findByText(/\.gitignore/u);

  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await rendered.findByText('Added tides.');

  expect({ said: said.textContent, calls: ctx.stub.calls }).toStrictEqual({
    said: 'Skipped .gitignore (hidden).',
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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await rendered.findByRole('dialog', { name: 'Replace the skill?' });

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

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Replace it' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The skill of this name is gone or retired now');
});

test('it asks about, and then writes, the name without the spaces around it', async () => {
  const ctx = setupTest();

  const rendered = render(
    <AddSkill skills={[buildMockListedSkill({ name: 'tides', version: 'v-old' })]} />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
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

test('it keeps a pasted draft if you decline a folder import', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'lanterns');
  await ctx.user.type(rendered.getByLabelText('Text of SKILL.md'), 'Hang them high.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/SKILL.md', 'Read the table.'),
  ]);

  const keep = await rendered.findByRole('button', { name: 'Keep my draft' });

  await ctx.user.click(keep);

  expect(rendered.getByLabelText('Name')).toHaveValue('lanterns');
  expect(rendered.getByLabelText('Text of SKILL.md')).toHaveValue('Hang them high.');
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it keeps the name and explains a failed folder read', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));

  const file = ctx.buildFile('tides/SKILL.md', 'Read the table.');

  Object.defineProperty(file, 'arrayBuffer', {
    value: () => Promise.reject(new Error('Unavailable')),
  });

  await ctx.user.type(rendered.getByLabelText('Name'), 'lanterns');
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));
  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [file]);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Couldn’t read the folder');

  await ctx.user.click(rendered.getByRole('button', { name: 'Write a skill' }));

  expect(rendered.getByLabelText('Name')).toHaveValue('lanterns');
});

test('it shows which version the new files will replace', async () => {
  const ctx = setupTest();

  const rendered = render(<AddSkill skills={[buildMockListedSkill({ number: 4 })]} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'kites');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  expect(rendered.getByRole('dialog', { name: 'Replace the skill?' })).toHaveTextContent(
    'Replace every file in kites (version 4)?',
  );
});

test('it starts on SKILL.md even when the chosen folder starts with another file', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/tables/north.md', 'High at noon.'),
    ctx.buildFile('tides/SKILL.md', 'Check the calendar.'),
  ]);

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  expect(box).toHaveValue('Check the calendar.');
  expect(rendered.getByRole('combobox', { name: 'File' })).toHaveDisplayValue('SKILL.md');
});

test('it loads the folder over a draft only after you choose to replace it', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'lanterns');
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('tides/SKILL.md', 'Read the table.'),
  ]);

  const replace = await rendered.findByRole('button', { name: 'Use folder' });

  await ctx.user.click(replace);

  expect(rendered.getByLabelText('Name')).toHaveValue('tides');
  expect(rendered.getByLabelText('Text of SKILL.md')).toHaveValue('Read the table.');
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it explains why you cannot replace a built-in skill', async () => {
  const ctx = setupTest();

  const rendered = render(
    <AddSkill skills={[buildMockListedSkill({ skillID: null, name: 'screens:widgets' })]} />,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'screens:widgets');

  expect(rendered.getByRole('button', { name: 'Add the skill' })).toBeDisabled();
  expect(rendered.getByRole('alert')).toHaveTextContent('built-in');
});

test('it keeps the original folder omissions when you decline the next import', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  const folder = rendered.getByLabelText('Take it from a folder');

  await ctx.user.upload(folder, [
    ctx.buildFile('tides/SKILL.md', 'Read the tide.'),
    ctx.buildFile('tides/.notes', 'Soon.'),
  ]);

  await rendered.findByDisplayValue('tides');
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('lights/SKILL.md', 'Turn on the lights.'),
  ]);

  const keep = await rendered.findByRole('button', { name: 'Keep my draft' });

  await ctx.user.click(keep);

  expect(rendered.getByText(/\.notes/u)).toBeVisible();
  expect(rendered.getByLabelText('Name')).toHaveValue('tides');
});

test('it keeps a written draft when a folder has no importable files', async () => {
  const ctx = setupTest();
  const rendered = render(<AddSkill skills={[]} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'lights');
  await ctx.user.type(rendered.getByLabelText('Text of SKILL.md'), 'Turn on the lights.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Import folder' }));

  expect(rendered.getByRole('button', { name: 'Choose folder' })).toBeEnabled();

  await ctx.user.upload(rendered.getByLabelText('Take it from a folder'), [
    ctx.buildFile('weather/.git/config', 'Skipped.'),
  ]);

  await rendered.findByText(/No text files to import/u);
  await ctx.user.click(rendered.getByRole('button', { name: 'Back to draft' }));

  expect(rendered.getByLabelText('Name')).toHaveValue('lights');
  expect(rendered.getByLabelText('Text of SKILL.md')).toHaveValue('Turn on the lights.');
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it dismisses a replacement without closing the editor or posting', async () => {
  const ctx = setupTest();

  const rendered = render(<AddSkill skills={[buildMockListedSkill()]} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a skill' }));
  await ctx.user.type(rendered.getByLabelText('Name'), 'kites');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the skill' }));

  expect(rendered.getByRole('button', { name: 'Keep it as it is' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('dialog', { name: 'Add a skill' })).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Replace it' })).toBeNull();
  expect(rendered.getByLabelText('Name')).toHaveValue('kites');
  expect(ctx.stub.calls).toStrictEqual([]);
});
