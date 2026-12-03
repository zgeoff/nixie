const tab = {
  type: 'string',
  minLength: 1,
  description: 'The ID of an open tab, as computer.browser_open returns it, such as t1.',
};

const element = {
  type: 'string',
  minLength: 1,
  description:
    'The ID of a control, as computer.browser_read in snapshot mode marks it, such as E4.',
};

const path = {
  type: 'string',
  minLength: 1,
  description:
    'The path of the file, under ~/files or relative to it, such as notes/plan.md or ' +
    '~/files/downloads/report.pdf.',
};

export const computerInputSchema = { tab, element, path };
