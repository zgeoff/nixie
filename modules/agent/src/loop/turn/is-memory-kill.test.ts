import { expect, test } from 'bun:test';
import { isMemoryKill } from './is-memory-kill.ts';

test.each([
  {
    title: 'the sentence for a memory kill',
    detail: 'the guest ran out of memory in its 512 MiB sandbox',
    is: true,
  },
  {
    title: 'an error message that quotes it',
    detail: 'no provider guest started: the guest ran out of memory in its 512 MiB sandbox',
    is: false,
  },
  {
    title: 'the sentence with more after it',
    detail: 'the guest ran out of memory in its 512 MiB sandbox\nfrom 10.0.0.7',
    is: false,
  },
])('it says $is for $title', (row) => {
  expect(isMemoryKill(row.detail)).toBe(row.is);
});
