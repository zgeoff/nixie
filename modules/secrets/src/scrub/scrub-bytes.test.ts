import { expect, test } from 'bun:test';
import { buildValueForms } from './build-value-forms.ts';
import { scrubBytes } from './scrub-bytes.ts';

test('it replaces each occurrence of a form with the marker', () => {
  const scrubbed = scrubBytes(Buffer.from('a fake-value b fake-value'), [
    ...buildValueForms('fake-value'),
  ]);

  expect(Buffer.from(scrubbed).toString()).toBe('a [secret removed] b [secret removed]');
});

test('it scrubs the longer form whole when one form holds another', () => {
  const scrubbed = scrubBytes(Buffer.from('x fake-value-long y'), [
    ...buildValueForms('fake-value'),
    ...buildValueForms('fake-value-long'),
  ]);

  expect(Buffer.from(scrubbed).toString()).toBe('x [secret removed] y');
});

test('it scrubs each form in turn when the forms take turns in the text', () => {
  const scrubbed = scrubBytes(Buffer.from('fake-one fake-two fake-one fake-two'), [
    ...buildValueForms('fake-one'),
    ...buildValueForms('fake-two'),
  ]);

  expect(Buffer.from(scrubbed).toString()).toBe(
    '[secret removed] [secret removed] [secret removed] [secret removed]',
  );
});

test('it finds a form again after a scrub passed the start of its first match', () => {
  const scrubbed = scrubBytes(Buffer.from('fake-value-tail value-tail'), [
    ...buildValueForms('fake-value'),
    ...buildValueForms('value-tail'),
  ]);

  expect(Buffer.from(scrubbed).toString()).toBe('[secret removed]-tail [secret removed]');
});

test('it scrubs two forms that sit side by side with no gap', () => {
  const scrubbed = scrubBytes(Buffer.from('<fake-onefake-two>'), [
    ...buildValueForms('fake-one'),
    ...buildValueForms('fake-two'),
  ]);

  expect(Buffer.from(scrubbed).toString()).toBe('<[secret removed][secret removed]>');
});

test('it returns the bytes it was given when no form occurs', () => {
  const bytes = Buffer.from('nothing here');

  expect(scrubBytes(bytes, [...buildValueForms('fake-value')])).toBe(bytes);
});

test('it scrubs a form inside binary bytes', () => {
  const bytes = Buffer.concat([
    Buffer.from([0, 255, 1]),
    Buffer.from('fake-value'),
    Buffer.from([2]),
  ]);

  const scrubbed = scrubBytes(bytes, buildValueForms('fake-value'));

  expect(Buffer.from(scrubbed)).toStrictEqual(
    Buffer.concat([Buffer.from([0, 255, 1]), Buffer.from('[secret removed]'), Buffer.from([2])]),
  );
});

test('it ignores an empty form', () => {
  const bytes = Buffer.from('nothing here');

  expect(scrubBytes(bytes, buildValueForms(''))).toBe(bytes);
});
