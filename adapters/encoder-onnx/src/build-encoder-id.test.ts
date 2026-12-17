import { expect, test } from 'bun:test';
import { buildEncoderID } from './build-encoder-id.ts';
import { ONNX_ENCODER_ID } from './start-onnx-encoder.ts';

test('#buildEncoderID names the same pinned files the same way each time', () => {
  const pinned = [
    { name: 'onnx/model.onnx', sha256: 'aa11' },
    { name: 'tokenizer.json', sha256: 'bb22' },
  ];

  expect(buildEncoderID(pinned, 'chunk 100')).toBe(buildEncoderID([...pinned], 'chunk 100'));
});

test.each([
  ['a changed checksum', [{ name: 'onnx/model.onnx', sha256: 'aa12' }]],
  ['a renamed file', [{ name: 'onnx/model2.onnx', sha256: 'aa11' }]],
  [
    'an added file',
    [
      { name: 'onnx/model.onnx', sha256: 'aa11' },
      { name: 'x.json', sha256: 'cc' },
    ],
  ],
])('#buildEncoderID gives a different id for %s', (_change, changed) => {
  const pinned = [{ name: 'onnx/model.onnx', sha256: 'aa11' }];

  expect(buildEncoderID(changed, 'chunk 100')).not.toBe(buildEncoderID(pinned, 'chunk 100'));
});

test('#buildEncoderID gives a different id for other chunk settings', () => {
  const pinned = [{ name: 'onnx/model.onnx', sha256: 'aa11' }];

  expect(buildEncoderID(pinned, 'chunk 400')).not.toBe(buildEncoderID(pinned, 'chunk 100'));
});

test('it names the pinned model without loading it', () => {
  expect(ONNX_ENCODER_ID).toMatch(/^onnx-[0-9a-f]{16}$/u);
});
