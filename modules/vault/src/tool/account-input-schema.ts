const tab = {
  type: 'string',
  minLength: 1,
  description: 'The ID of an open tab that shows the sign-in page, such as t1.',
};

const account = {
  type: 'string',
  minLength: 1,
  description: 'The ID of the account, as account.list returns it, such as a7q2m9x4kd.',
};

const submit = {
  type: 'string',
  minLength: 1,
  description:
    'The ID of the control that submits the form, as computer.browser_read in snapshot mode marks it, such as E7.',
};

export const accountInputSchema = { tab, account, submit };
