import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ScriptText } from './script-text.tsx';

test.each([
  {
    name: 'HTML',
    language: 'html',
    text: '<article><h2>Seeds</h2><p>Basil</p></article>',
    formatted: '<article>\n  <h2>Seeds</h2>\n  <p>Basil</p>\n</article>',
  },
  {
    name: 'CSS',
    language: 'css',
    text: '.pot{color:blue}',
    formatted: '.pot {\n  color: blue;\n}',
  },
  {
    name: 'JSON',
    language: 'json',
    text: '{"plants":2}',
    formatted: '{ "plants": 2 }',
  },
  {
    name: 'JavaScript',
    language: 'javascript',
    text: 'const seeds=2',
    formatted: 'const seeds = 2;',
  },
] as const)('it shows the original $name first and returns to it exactly', async (example) => {
  const user = userEvent.setup();

  const page = render(
    <ScriptText text={example.text} language={example.language} label="File contents" />,
  );

  const block = page.getByLabelText('File contents');

  expect(page.getByText(example.name)).toBeVisible();
  expect(block.textContent).toBe(example.text);

  const original = await page.findByRole('button', { name: 'Show original' });

  expect(block.textContent).toBe(example.formatted);
  expect(block.querySelector('[data-token]')).not.toBeNull();
  expect(block.querySelector('article')).toBeNull();

  original.focus();

  await user.keyboard('{Enter}');

  expect(block.textContent).toBe(example.text);

  await user.click(page.getByRole('button', { name: 'Show formatted' }));

  expect(block.textContent).toBe(example.formatted);
});

test('it keeps the next file visible if a previous format finishes late', async () => {
  const page = render(<ScriptText text="let width=60" />);

  page.rerender(<ScriptText text=".note{margin:0}" language="css" label="Theme" />);

  await page.findByRole('button', { name: 'Show original' });

  expect(page.getByLabelText('Theme').textContent).toBe('.note {\n  margin: 0;\n}');
  expect(page.container.textContent).not.toContain('width');
});

test('it formats inline styles and script text in an HTML file without running it', async () => {
  const text = '<style>.pot{color:green}</style><script>const leaves=4</script>';
  const page = render(<ScriptText language="html" text={text} label="Plant" />);

  const original = await page.findByRole('button', { name: 'Show original' });

  const source = page.getByLabelText('Plant');

  expect(source.textContent).toContain('color: green;');
  expect(source.textContent).toContain('const leaves = 4;');
  expect(source.querySelector('style,script')).toBeNull();

  await userEvent.click(original);

  expect(source.textContent).toBe(text);
});
