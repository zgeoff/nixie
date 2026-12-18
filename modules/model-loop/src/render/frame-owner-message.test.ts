import { expect, test } from 'bun:test';
import { frameOwnerMessage } from './frame-owner-message.ts';

test('it frames the text with who sent it and when, escaping quotes in the attributes', () => {
  expect(
    frameOwnerMessage({ from: 'Rowan "Ro" & co', sent: 'Tue 13 Oct, 14:05, Sydney', text: 'Hi' }),
  ).toBe(
    [
      '<owner-message from="Rowan &quot;Ro&quot; &amp; co" sent="Tue 13 Oct, 14:05, Sydney">',
      'Hi',
      '</owner-message>',
    ].join('\n'),
  );
});

test('it puts the short ID first when the message has one', () => {
  expect(
    frameOwnerMessage({
      id: 'c4kf2',
      from: 'Rowan',
      sent: 'Tue 13 Oct, 14:05, Sydney',
      text: 'Hi',
    }),
  ).toBe(
    [
      '<owner-message id="c4kf2" from="Rowan" sent="Tue 13 Oct, 14:05, Sydney">',
      'Hi',
      '</owner-message>',
    ].join('\n'),
  );
});

test('it ends the element with the device the message came from, escaped', () => {
  expect(
    frameOwnerMessage({
      id: 'c4kf2',
      from: 'Rowan',
      sent: 'Tue 13 Oct, 14:05, Sydney',
      session: 'Ro\'s "big" phone',
      text: 'Hi',
    }),
  ).toBe(
    [
      '<owner-message id="c4kf2" from="Rowan" sent="Tue 13 Oct, 14:05, Sydney" session="Ro\'s &quot;big&quot; phone">',
      'Hi',
      '</owner-message>',
    ].join('\n'),
  );
});
