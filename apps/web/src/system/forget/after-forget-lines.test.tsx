import { expect, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { AfterForgetLines } from './after-forget-lines.tsx';

test('it warns that restoring an older backup can bring back what you forgot, and asks nixie nothing', () => {
  const stub = buildStubNixie({});
  const rendered = render(<AfterForgetLines />, { nixie: stub.nixie });

  expect({ text: rendered.container.textContent, calls: stub.calls }).toStrictEqual({
    text: 'Restoring an older backup can bring it back. Delete older backups to prevent that.',
    calls: [],
  });
});
