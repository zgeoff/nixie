import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { EnrolForm } from './enrol-form.tsx';

test('it says where a browser and where a wall screen get their codes', () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <EnrolForm client={stub.nixie.client} notice={null} onEnrolled={() => {}} />,
  );

  expect(rendered.getByRole('main')).toHaveTextContent(
    /Run nixie enrol-code on the host for a code\..* For a screen on a wall, press Get a code on the Screens page of a browser that is signed in to nixie\./u,
  );
});
