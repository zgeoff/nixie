import { expect, test } from 'bun:test';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { backupsModule } from './backups-module.ts';

test('it warns about restoring older copies without asking for a backup status', () => {
  const stub = buildStubNixie({});
  const rendered = render(<AfterForgetLines />, { nixie: stub.nixie, modules: [backupsModule] });

  expect(
    rendered.getByText(
      'Restoring an older backup can bring it back. Delete older backups to prevent that.',
    ),
  ).toBeInTheDocument();

  expect(stub.calls.filter((call) => call.operation === 'backups.read')).toStrictEqual([]);
});
