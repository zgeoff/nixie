import { expect, test } from 'bun:test';
import { renderToString } from 'react-dom/server';
import { TranscriptSwitch } from './transcript-switch';

test('it renders the switch disabled on the server, before React can take its click', () => {
  const markup = renderToString(<TranscriptSwitch isOn={false} onChange={() => {}} />);

  expect(markup).toMatch(/<input[^>]*disabled=""/u);
});
