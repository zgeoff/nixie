import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MessageItem } from './message-item.tsx';

test("it shows the last error in a failed task's message without the marks for the model", () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'tasks' },
        state: 'present',
        text: 'The task "Compare kettles" failed and did no more work.\n\nThe last error:\n<tool-result source="untrusted" fence="3f9a51c07be2">\nthe kettle model refused it\n</tool-result fence="3f9a51c07be2">',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const error = rendered.getByText(/The last error:/u);

  expect(error.textContent).toBe('The last error:\nthe kettle model refused it');
});

test("it puts a message's forget above its files, which can grow as they load", () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'The bed plan.',
        files: ['file-1'],
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie, modules: [{ name: 'files', FileView: () => <p>plan.png</p> }] },
  );

  expect(rendered.getByRole('listitem')).toHaveTextContent(/The bed plan\.\s*Forget\s*plan\.png$/u);
});
