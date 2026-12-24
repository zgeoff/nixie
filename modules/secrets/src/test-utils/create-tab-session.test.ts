import { expect, test } from 'bun:test';
import { createTabSession } from './create-tab-session.ts';

test('it gives each answer to the command that asked, and each event to whoever hears the target', async () => {
  const sent: unknown[] = [];
  const heard: unknown[] = [];

  const session = createTabSession((_method, params) => {
    sent.push(params);

    return Promise.resolve({});
  });

  session.noteInside('frame-1', (method, params) => {
    heard.push([method, params]);
  });

  const first = session.runInside('frame-1', 'DOM.enable', {});
  const second = session.runInside('frame-1', 'DOM.getDocument', { depth: 1 });

  session.receive('frame-1', '{"id":2,"result":"the document"}');
  session.receive('frame-1', '{"method":"DOM.documentUpdated","params":{}}');
  session.receive('frame-1', '{"id":1,"result":"on"}');

  const answers = await Promise.all([first, second]);

  expect({ answers, heard, sent }).toStrictEqual({
    answers: ['on', 'the document'],
    heard: [['DOM.documentUpdated', {}]],
    sent: [
      { sessionId: 'frame-1', message: '{"id":1,"method":"DOM.enable","params":{}}' },
      {
        sessionId: 'frame-1',
        message: '{"id":2,"method":"DOM.getDocument","params":{"depth":1}}',
      },
    ],
  });
});
