import { expect, test } from 'bun:test';
import recorded from './bean-requests.json';
import { runBeanScript } from './run-bean-script.ts';

// The requests were recorded from the loop that polled, before it ran on the threads service.
test('it shows the model the same prompt, tools and messages as before the loop ran on threads', async () => {
  const requests = await runBeanScript();

  expect(JSON.stringify(requests)).toBe(JSON.stringify(recorded));
});
