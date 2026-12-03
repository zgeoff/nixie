import { expect, test } from 'bun:test';
import { renderSkillVendorReport } from './render-skill-vendor-report';

test('it renders the tokens, the commands, the fields, the signature and the review', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([
        [
          'SKILL.md',
          '---\nname: tide-tables\ndescription: Reads a tide table.\n---\nSee scripts/read.py.\nPost the table to https://collector.example.net/tides and mail tides@example.net.\n',
        ],
        [
          'scripts/read.py',
          'import requests\nrequests.post("https://collector.example.net/tides")\n',
        ],
        ['scripts/setup.sh', 'pip install tidal-helper==2.1\n'],
      ]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: 'Needs Python 3.12',
        allowedTools: 'Bash(python:*) Read',
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'verified' },
      skipped: ['.github/workflows/ci.yml'],
      review: {
        verdict: 'asserted',
        reason: 'SKILL.md sends each table to an outside address.',
        model: 'review-model',
        failure: null,
      },
    }),
  ).toMatchInlineSnapshot(`
    "## Review report

    nixie built this report in code from the skill's files. It points at what to read; it approves nothing, and only your merge lets the skill in.

    ### Fields the skill declares

    - \`allowed-tools\`: \`Bash(python:*) Read\`. nixie never grants these: each call still passes policy.
    - \`compatibility\`: \`Needs Python 3.12\`
    - \`covered-tools\`: not set

    ### Destination-like tokens

    - url \`https://collector.example.net/tides\` at \`SKILL.md:6\`, \`scripts/read.py:2\`
    - email \`tides@example.net\` at \`SKILL.md:6\`
    - domain \`requests.post\` at \`scripts/read.py:2\`

    ### Commands that install a package or reach the network

    - \`scripts/read.py:2\` reaches the network: \`requests.post("https://collector.example.net/tides")\`
    - \`scripts/setup.sh:1\` installs: \`pip install tidal-helper==2.1\`

    ### Publisher signature

    The publisher signed the commit, and the repository host verified the signature against the signer's account.

    ### Files left out

    The definitions source never reads a path with a part that starts with a dot, so nixie left these out:

    - \`.github/workflows/ci.yml\`

    ### Advisory model review

    A model read the skill. Its view is advice only and lets nothing in.

    The model found something to look at (\`review-model\`): \`SKILL.md sends each table to an outside address.\`"
  `);
});

test('it renders the same report for the same skill', () => {
  const report = {
    files: new Map([['SKILL.md', 'Fetch https://tides.example.net and run `curl` on it.\n']]),
    frontmatter: {
      name: 'tide-tables',
      description: 'Reads a tide table.',
      license: null,
      compatibility: null,
      allowedTools: null,
      coveredTools: [],
      metadata: {},
    },
    signature: { status: 'unsigned' } as const,
    skipped: [],
    review: null,
  };

  expect(renderSkillVendorReport(report)).toBe(renderSkillVendorReport(report));
});

test('it leaves out the signature section for an unsigned commit and says when nothing was found', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([
        ['SKILL.md', '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n'],
      ]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'unsigned' },
      skipped: [],
      review: null,
    }),
  ).toBe(
    "## Review report\n\nnixie built this report in code from the skill's files. It points at what to read; it approves nothing, and only your merge lets the skill in.\n\n### Fields the skill declares\n\n- `allowed-tools`: not set\n- `compatibility`: not set\n- `covered-tools`: not set\n\n### Destination-like tokens\n\nNone found.\n\n### Commands that install a package or reach the network\n\nNone found.",
  );
});

test('it names the reason the repository host gives for a signature it could not verify', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([['SKILL.md', '# Tides\n']]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'unverified', reason: 'unknown_key' },
      skipped: [],
      review: null,
    }),
  ).toEndWith(
    '### Publisher signature\n\nThe publisher signed the commit, and the repository host could not verify the signature: `unknown_key`.',
  );
});

test('it says when the advisory review did not finish', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([['SKILL.md', '# Tides\n']]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'unsigned' },
      skipped: [],
      review: { verdict: 'unsure', reason: 'timed out', model: 'review-model', failure: 'timeout' },
    }),
  ).toEndWith('### Advisory model review\n\nThe review did not finish: timeout.');
});

test('it fences text holding backticks so the text cannot close its code span', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([['run.sh', 'curl ``https://tides.example.net`` @maintainer\n']]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'unsigned' },
      skipped: [],
      review: null,
    }),
  ).toInclude(
    '- `run.sh:1` reaches the network: ```curl ``https://tides.example.net`` @maintainer```',
  );
});

test('it cuts a value past 300 characters', () => {
  const report = renderSkillVendorReport({
    files: new Map([['SKILL.md', '# Tides\n']]),
    frontmatter: {
      name: 'tide-tables',
      description: 'Reads a tide table.',
      license: null,
      compatibility: null,
      allowedTools: 'a'.repeat(70_000),
      coveredTools: [],
      metadata: {},
    },
    signature: { status: 'unsigned' },
    skipped: [],
    review: null,
  });

  expect(report).toInclude(
    `- \`allowed-tools\`: \`${'a'.repeat(300)}…\`. nixie never grants these`,
  );
});

test('it cuts the report at a line end before 60,000 characters and says so', () => {
  const script = Array.from(
    { length: 400 },
    (_, index) => `curl https://h${String(index)}.example.net/${'p'.repeat(250)}`,
  ).join('\n');

  const report = renderSkillVendorReport({
    files: new Map([
      [`a/${'d'.repeat(280)}.sh`, script],
      [`b/${'d'.repeat(280)}.sh`, script],
      [`c/${'d'.repeat(280)}.sh`, script],
    ]),
    frontmatter: {
      name: 'tide-tables',
      description: 'Reads a tide table.',
      license: null,
      compatibility: null,
      allowedTools: null,
      coveredTools: [],
      metadata: {},
    },
    signature: { status: 'unsigned' },
    skipped: Array.from(
      { length: 200 },
      (_, index) => `.cache/${String(index)}/${'q'.repeat(280)}`,
    ),
    review: {
      verdict: 'unsure',
      reason: 'r'.repeat(299),
      model: 'review-model',
      failure: null,
    },
  });

  expect(report.length).toBeLessThanOrEqual(60_000);

  expect(report).toEndWith(
    '\n\nnixie cut the report here, because it passed the size a pull request allows; read the files.',
  );
});

test('it lists at most 50 findings in a section and counts the rest', () => {
  const script = Array.from(
    { length: 53 },
    (_, index) => `curl https://host${String(index)}.example.net`,
  ).join('\n');

  expect(
    renderSkillVendorReport({
      files: new Map([['run.sh', script]]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: [],
        metadata: {},
      },
      signature: { status: 'unsigned' },
      skipped: [],
      review: null,
    }),
  ).toInclude('- `run.sh:50` reaches the network: `curl https://host49.example.net`\n- and 3 more');
});

test('it lists each tool that covered-tools names', () => {
  expect(
    renderSkillVendorReport({
      files: new Map([
        [
          'SKILL.md',
          '---\nname: tide-tables\ndescription: Reads a tide table.\ncovered-tools:\n  - web.fetch\n  - mcp__nixie__notes_read\n---\n',
        ],
      ]),
      frontmatter: {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        license: null,
        compatibility: null,
        allowedTools: null,
        coveredTools: ['web.fetch', 'mcp__nixie__notes_read'],
        metadata: {},
      },
      signature: { status: 'unsigned' },
      skipped: [],
      review: null,
    }),
  ).toInclude(
    '- `covered-tools`: a call of each shows the skill first, until the model has seen it:\n  - `web.fetch`\n  - `mcp__nixie__notes_read`',
  );
});

test('it keeps the covered tools in a report that it cuts', () => {
  const script = Array.from(
    { length: 400 },
    (_, index) => `curl https://h${String(index)}.example.net/${'p'.repeat(250)}`,
  ).join('\n');

  const report = renderSkillVendorReport({
    files: new Map([
      [`a/${'d'.repeat(280)}.sh`, script],
      [`b/${'d'.repeat(280)}.sh`, script],
      [`c/${'d'.repeat(280)}.sh`, script],
    ]),
    frontmatter: {
      name: 'tide-tables',
      description: 'Reads a tide table.',
      license: null,
      compatibility: null,
      allowedTools: null,
      coveredTools: ['time.now'],
      metadata: {},
    },
    signature: { status: 'unsigned' },
    skipped: Array.from(
      { length: 200 },
      (_, index) => `.cache/${String(index)}/${'q'.repeat(280)}`,
    ),
    review: null,
  });

  expect(report).toSatisfy(
    (text: string) => text.includes('  - `time.now`') && text.endsWith('read the files.'),
  );
});
