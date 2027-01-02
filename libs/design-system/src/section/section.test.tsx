import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Section } from './section.tsx';

test('it is a region named by its heading', () => {
  const rendered = render(
    <Section detail={2} level={3} title="Ready to pick">
      Peas
    </Section>,
  );

  const region = rendered.getByRole('region', { name: 'Ready to pick' });
  const heading = rendered.getByRole('heading', { level: 3, name: 'Ready to pick' });

  expect(region).toContainElement(heading);
});

test('it gives its heading the ID that a link on the page points at', () => {
  const rendered = render(
    <Section id="ready" title="Ready to pick">
      Peas
    </Section>,
  );

  expect({
    heading: rendered.getByRole('heading').id,
    region: rendered.getByRole('region', { name: 'Ready to pick' }).tagName,
  }).toStrictEqual({ heading: 'ready', region: 'SECTION' });
});

test('it hides all of itself, and keeps what it holds', () => {
  const rendered = render(
    <Section hidden title="Ready to pick">
      <input aria-label="Crop" defaultValue="Peas" />
    </Section>,
  );

  expect(rendered.queryByRole('region')).toBeNull();
  expect(rendered.getByLabelText('Crop')).toHaveValue('Peas');
});
