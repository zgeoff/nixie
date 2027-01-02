import { expect, test } from 'bun:test';
import { act, render, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { InspectReplyButton } from './inspect-reply-button.tsx';
import { InspectionSwitch } from './inspection-switch.tsx';
import { makeInspectionReader } from './make-inspection-reader.ts';
import { RequestInspection } from './request-inspection.tsx';
import type { InspectedInput, ReadInspectedInput } from './types.ts';

test('it keeps the selected request as replies arrive and renders the full body as text', async () => {
  const user = userEvent.setup();
  const body = '{"messages":[{"role":"user","content":"<em>Check the barometer.</em>"}]}';
  const messageID = 'old-reply';

  const readDetails: ReadInspectedInput = (selection) => {
    const found: InspectedInput | null =
      selection.kind === 'reply' && selection.messageID === messageID
        ? {
            source: 'copy',
            agent: 'Weather observer',
            turnID: 'morning',
            requestID: 'first',
            requests: [
              {
                requestID: 'first',
                turnID: 'morning',
                outcome: 'answered',
                purpose: 'turn',
                provider: 'Orchard',
                model: 'Rain gauge',
                replyID: messageID,
              },
            ],
            body: null,
            gaps: [],
          }
        : null;

    return Promise.resolve(found);
  };

  const downloads: string[] = [];

  const read = makeInspectionReader(
    {
      openFile: (requestID, options) => {
        downloads.push(`${options?.download}/${requestID}`);

        return Promise.resolve({ kind: 'opened', file: new File([body], 'request.json') });
      },
    },
    readDetails,
  );

  const elements = (
    <>
      <InspectionSwitch onClose={() => {}} />
      <InspectReplyButton messageID={messageID} />
    </>
  );

  const view = render(
    <RequestInspection threadID="station" latestReplyID={messageID} turns={[]} read={read}>
      {elements}
    </RequestInspection>,
  );

  await user.click(view.getByRole('checkbox', { name: 'Model input' }));

  const pane = within(view.getByRole('complementary', { name: 'What the model was sent' }));

  await pane.findByText(body);

  expect(pane.queryByRole('combobox', { name: 'Request' })).toBeNull();

  view.rerender(
    <RequestInspection threadID="station" latestReplyID="new-reply" turns={[]} read={read}>
      {elements}
    </RequestInspection>,
  );

  expect({
    source: pane.getByRole('heading', { name: 'Saved' }).textContent,
    body: pane.getByText(body).textContent,
    html: view.container.querySelector('em'),
    downloads,
  }).toStrictEqual({ source: 'Saved', body, html: null, downloads: ['request-copies/first'] });
});

test('it closes the options it stands in, so you can reach the replies', async () => {
  const user = userEvent.setup();

  const view = render(
    <RequestInspection
      threadID="station"
      latestReplyID="reply"
      turns={[]}
      read={() => Promise.resolve(null)}
    >
      <details open>
        <summary>Options</summary>
        <InspectionSwitch
          onClose={() => {
            view.getByText('Options').closest('details')?.removeAttribute('open');
          }}
        />
      </details>
    </RequestInspection>,
  );

  await user.click(view.getByRole('checkbox', { name: 'Model input' }));

  expect(view.getByLabelText('Model input')).toBeChecked();
  expect(view.getByText('Options').closest('details')).not.toHaveAttribute('open');

  await user.click(view.getByRole('button', { name: 'Close model input' }));

  expect(view.queryByRole('complementary', { name: 'What the model was sent' })).toBeNull();
  expect(view.getByText('Options')).toHaveFocus();
});

test('it discards a late authorized response after the selected reply is denied', async () => {
  const user = userEvent.setup();
  const late = Promise.withResolvers<InspectedInput>();

  const read: ReadInspectedInput = (selection) =>
    selection.kind === 'reply' && selection.messageID === 'late-reply'
      ? late.promise
      : Promise.resolve(null);

  const view = render(
    <RequestInspection threadID="station" latestReplyID="late-reply" turns={[]} read={read}>
      <InspectionSwitch onClose={() => {}} />
      <InspectReplyButton messageID="denied-reply" />
    </RequestInspection>,
  );

  await user.click(view.getByRole('checkbox', { name: 'Model input' }));
  await user.click(view.getByRole('button', { name: 'Inspect model input' }));

  const pane = within(view.getByRole('complementary', { name: 'What the model was sent' }));

  await pane.findByText('Model input unavailable.');

  await act(async () => {
    late.resolve({
      source: 'copy',
      agent: 'Weather observer',
      turnID: 'morning',
      requestID: 'late',
      requests: [
        {
          requestID: 'late',
          turnID: 'morning',
          outcome: 'answered',
          purpose: 'turn',
          provider: 'Orchard',
          model: 'Rain gauge',
          replyID: 'late-reply',
        },
      ],
      body: 'A private observation',
      gaps: [],
    });

    await late.promise;
  });

  expect({
    notice: pane.getByRole('status').textContent,
    lateBody: pane.queryByText('A private observation'),
    lateAgent: pane.queryByText(/Weather observer/u),
  }).toStrictEqual({ notice: 'Model input unavailable.', lateBody: null, lateAgent: null });
});
