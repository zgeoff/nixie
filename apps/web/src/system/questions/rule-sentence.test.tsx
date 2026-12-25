import { expect, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { RuleSentence } from './rule-sentence.tsx';

test('it names an actor by its name, and leaves a value that only holds an ID', () => {
  const rendered = render(
    <RuleSentence
      names={new Map([['actor-1', 'the `host`']])}
      sentence="the actor is `actor-1` and `path` is `logs/actor-1`"
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.container).toHaveTextContent('the actor is the `host` and path is logs/actor-1');
});
