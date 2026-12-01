// A skill written for the time tool, and a job that holds both and fires every 5 minutes. The job
// keeps its session from one job run to the next, so its second job run is in the same context.
export const skillToolDefinitions = {
  skills: [
    {
      name: 'tide-tables',
      description: 'Reads a tide table.',
      body: '# Tides\nRead the clock before the table.',
      tools: ['time.now'],
    },
  ],
  taskDefinitions: [
    {
      id: 'check-the-tide',
      yaml: [
        'name: Check the tide',
        'brief: Check the tide and report it.',
        'context: continuing',
        'tools:',
        '  - time.now',
        'skills:',
        '  - tide-tables',
        'trigger:',
        '  schedule:',
        '    every:',
        '      minutes: 5',
        '',
      ].join('\n'),
      instructions: 'Keep the report to one line.\n',
    },
  ],
};
