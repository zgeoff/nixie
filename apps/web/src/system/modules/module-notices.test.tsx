import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { ModuleNotices } from './module-notices.tsx';

test('it keeps the line of every other module when one throws', () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const rendered = render(<ModuleNotices />, {
    nixie: buildStubNixie({}).nixie,
    modules: [
      { name: 'weather' },
      {
        name: 'shed',
        Notice: () => {
          throw new Error('the hose came off');
        },
      },
      { name: 'garden', Notice: () => <p>The beds are dry.</p> },
    ],
  });

  expect(rendered.container).toHaveTextContent(/^The beds are dry\.$/u);
});
