import { expect, spyOn, test } from 'bun:test';
import { createCallLog } from './create-call-log';

test('it names a saved log by the time it is given', () => {
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const created = spyOn(document, 'createElement');
  const log = createCallLog(() => 1_900_000_000_000);

  log.write();

  const link = created.mock.results.at(-1)?.value;

  expect(link).toHaveProperty('download', 'nixie-call-1900000000000.json');
  expect(click).toHaveBeenCalledTimes(1);

  click.mockRestore();
  created.mockRestore();
});
