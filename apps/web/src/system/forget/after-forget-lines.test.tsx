import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { AfterForgetLines } from './after-forget-lines.tsx';

test('it shows the line of each module that has one, also when another throws', () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const rendered = render(<AfterForgetLines />, {
    nixie: buildStubNixie({}).nixie,
    modules: [
      { name: 'weather' },
      {
        name: 'shed',
        AfterForget: () => {
          throw new Error('the hose came off');
        },
      },
      { name: 'garden', AfterForget: () => <p>The compost keeps it a week.</p> },
    ],
  });

  expect(rendered.container).toHaveTextContent(/^The compost keeps it a week\.$/u);
});
