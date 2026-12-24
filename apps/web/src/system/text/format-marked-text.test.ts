import { expect, test } from 'bun:test';
import { formatMarkedText } from './format-marked-text.ts';

test.each([
  ['text with no fence', 'The figs are ripe.', 'The figs are ripe.'],
  [
    'one fenced text among nixie’s words',
    'The last error:\n<tool-result source="untrusted" fence="3f9a">\nthe kettle is cold\n</tool-result fence="3f9a">\nBye.',
    'The last error:\nthe kettle is cold\nBye.',
  ],
  [
    'two fenced texts',
    '<tool-result source="untrusted" fence="a1">\nfig\n</tool-result fence="a1"> <tool-result source="untrusted" fence="b2">\npear\n</tool-result fence="b2">',
    'fig pear',
  ],
  [
    'a fenced text that holds a closing tag of its own',
    '<tool-result source="untrusted" fence="3f9a">\n$& </tool-result fence="0000">\n</tool-result fence="3f9a">',
    '$& </tool-result fence="0000">',
  ],
  [
    'a text a model wrote that holds a block of its own',
    'Its title:\n<model-text fence="3f9a">\n<tool-result source="untrusted" fence="b2">\nfig\n</tool-result fence="b2">\n</model-text fence="3f9a">',
    'Its title:\n<tool-result source="untrusted" fence="b2">\nfig\n</tool-result fence="b2">',
  ],
  [
    'a fence that nothing closes',
    '<tool-result source="untrusted" fence="3f9a">\nfig',
    '<tool-result source="untrusted" fence="3f9a">\nfig',
  ],
])('it shows %s without the marks for the model', (_title, text, expected) => {
  expect(formatMarkedText(text)).toBe(expected);
});
