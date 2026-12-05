import { expect, test } from 'bun:test';
import { startTestAccountTools } from './start-test-account-tools';

test('it prepares and runs a sign-up on the library page with the made password in the fill', async () => {
  const tools = await startTestAccountTools();

  await tools.runCall('account.sign_up', tools.signUpInput);

  expect(tools.readFill().fields.map((field) => field.role)).toStrictEqual([
    'username',
    'new_password',
  ]);
});

test('it reads the secret of an entry that a sign-up made', async () => {
  const tools = await startTestAccountTools();
  const response = await tools.runCall('account.sign_up', tools.signUpInput);

  const created = response.kind === 'success' ? response.result['account'] : '';
  const account = typeof created === 'string' ? created : '';

  const secret = await tools.readSecret(account);

  expect(secret).toBe(tools.readFill().fields[1]?.value ?? '');
});
