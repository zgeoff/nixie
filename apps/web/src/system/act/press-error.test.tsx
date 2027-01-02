import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { NoAnswerError } from './no-answer-error.ts';
import { PressError } from './press-error.tsx';

test.each([null, undefined])('it draws nothing for %p', (nothing) => {
  const page = render(<PressError error={nothing}>The bed was not added.</PressError>);

  expect(page.container).toBeEmptyDOMElement();
});

test('it says at once what did not happen, and why', () => {
  const page = render(
    <PressError error={new TypeError('Failed to fetch')}>The bed was not added.</PressError>,
  );

  expect(page.getByRole('alert')).toHaveTextContent(
    /^The bed was not added\. nixie could not be reached\./u,
  );
});

test('it leaves out what did not happen when nixie may have done it', () => {
  const page = render(
    <PressError error={new NoAnswerError('beds.add')}>The bed was not added.</PressError>,
  );

  expect(page.getByRole('alert')).not.toHaveTextContent('The bed was not added.');
});
