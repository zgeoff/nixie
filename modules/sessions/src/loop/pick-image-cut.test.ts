import { expect, test } from 'bun:test';
import { pickImageCut } from './pick-image-cut';

test.each([
  {
    title: 'fewer images than the count',
    records: [
      { record: 10, bytes: [100, 100] },
      { record: 20, bytes: [100] },
    ],
  },
  {
    title: 'exactly the count and exactly the bytes',
    records: [
      { record: 10, bytes: [400, 400] },
      { record: 20, bytes: [400, 400] },
    ],
  },
])('it cuts nothing for $title', (row) => {
  expect(pickImageCut(row.records, null, { count: 4, bytes: 1600 })).toBeNull();
});

test('it cuts the oldest records once the count passes, down to half of it', () => {
  const records = [
    { record: 10, bytes: [10] },
    { record: 20, bytes: [10] },
    { record: 30, bytes: [10] },
    { record: 40, bytes: [10] },
    { record: 50, bytes: [10] },
  ];

  expect(pickImageCut(records, null, { count: 4, bytes: 10_000 })).toStrictEqual({
    from: 40,
    images: [
      { record: 10, place: 0 },
      { record: 20, place: 0 },
      { record: 30, place: 0 },
    ],
    isOversized: false,
  });
});

test('it cuts the oldest records once the bytes pass, down to half of them', () => {
  const records = [
    { record: 10, bytes: [600] },
    { record: 20, bytes: [350] },
    { record: 30, bytes: [200] },
  ];

  expect(pickImageCut(records, null, { count: 100, bytes: 1000 })).toStrictEqual({
    from: 30,
    images: [
      { record: 10, place: 0 },
      { record: 20, place: 0 },
    ],
    isOversized: false,
  });
});

test('it keeps the record with the newest image whole when that record alone passes half the limit', () => {
  const records = [
    { record: 10, bytes: [10, 10] },
    { record: 20, bytes: [10, 10, 10] },
  ];

  expect(pickImageCut(records, null, { count: 4, bytes: 10_000 })).toStrictEqual({
    from: 20,
    images: [
      { record: 10, place: 0 },
      { record: 10, place: 1 },
    ],
    isOversized: false,
  });
});

test('it marks each of 2 equal images in one record by its own place', () => {
  const records = [
    { record: 10, bytes: [500, 500] },
    { record: 20, bytes: [100] },
  ];

  expect(pickImageCut(records, null, { count: 100, bytes: 1000 })).toStrictEqual({
    from: 20,
    images: [
      { record: 10, place: 0 },
      { record: 10, place: 1 },
    ],
    isOversized: false,
  });
});

test('it counts only the records from an earlier cut on, and marks only the images that cut sent', () => {
  const records = [
    { record: 10, bytes: [10, 10] },
    { record: 20, bytes: [10] },
    { record: 30, bytes: [10] },
    { record: 40, bytes: [10, 10] },
  ];

  expect(pickImageCut(records, { from: 20 }, { count: 3, bytes: 10_000 })).toStrictEqual({
    from: 40,
    images: [
      { record: 20, place: 0 },
      { record: 30, place: 0 },
    ],
    isOversized: false,
  });
});

test('it leaves out the newest record when its images alone pass the limit, with every image before it', () => {
  const records = [
    { record: 10, bytes: [10] },
    { record: 20, bytes: [10, 10, 10] },
  ];

  expect(pickImageCut(records, null, { count: 2, bytes: 10_000 })).toStrictEqual({
    from: 21,
    images: [
      { record: 10, place: 0 },
      { record: 20, place: 0 },
      { record: 20, place: 1 },
      { record: 20, place: 2 },
    ],
    isOversized: true,
  });
});

test('it keeps the record after one whose images alone pass the limit whole', () => {
  const records = [
    { record: 10, bytes: [10, 10, 10] },
    { record: 20, bytes: [10] },
  ];

  expect(pickImageCut(records, null, { count: 2, bytes: 10_000 })).toStrictEqual({
    from: 20,
    images: [
      { record: 10, place: 0 },
      { record: 10, place: 1 },
      { record: 10, place: 2 },
    ],
    isOversized: true,
  });
});

test('it cuts nothing when the images from an earlier cut on fit the limit', () => {
  const records = [
    { record: 10, bytes: [10, 10, 10] },
    { record: 20, bytes: [10] },
  ];

  expect(pickImageCut(records, { from: 20 }, { count: 2, bytes: 10_000 })).toBeNull();
});
