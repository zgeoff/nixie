import type { DefinitionsRepo } from '@heynixie/definitions';
import {
  buildSkillVendorChange,
  defaultSizeLimits,
  manifestPath,
  skillsLockPath,
} from '@heynixie/definitions';
import type { RunCheck } from '@heynixie/sessions/checker-types';
import type { ToolCall, ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import type { KeyedQueue } from './make-keyed-queue';
import { makeKeyedQueue } from './make-keyed-queue';
import { parseSkillVendorInput } from './parse-skill-vendor-input';
import { parseVendoredSkill } from './parse-vendored-skill';
import { renderSkillVendorReport } from './render-skill-vendor-report';
import { runSkillVendorReview } from './run-skill-vendor-review';
import type { SkillSource } from './skill-source';

export interface SkillVendorContext {
  readonly source: SkillSource;
  readonly repo: DefinitionsRepo;

  readonly readReviewer: () => RunCheck | null;
}

export function buildSkillVendorTool(context: SkillVendorContext): ToolDefinition {
  const queue = makeKeyedQueue();

  return {
    name: 'skill.vendor',
    description:
      `Adds a published skill from a public ${context.source.label} repository, pinned at ` +
      "one commit, by opening a pull request on {{ owner.name }}'s definitions repo, and " +
      "returns the pull request's URL. The pull request holds the skill, its lock entry and " +
      'a review report. Use it when {{ owner.name }} wants a skill someone else wrote, and ' +
      'skill.write for a skill you write. The skill applies only after {{ owner.name }} ' +
      'merges the pull request. It refuses a skill that would replace one of ' +
      "{{ owner.name }}'s own.",
    input: {
      type: 'object',
      properties: {
        repository: {
          type: 'string',
          description: `The https URL of the ${context.source.label} repository, such as ${context.source.exampleRepository}.`,
        },
        path: {
          type: 'string',
          description:
            "The path of the skill's folder in the repository, such as skills/pdf-forms.",
        },
        commit: {
          type: 'string',
          description:
            'The full 40-character commit SHA to pin, never a branch, a tag or a short SHA, ' +
            'because only a full SHA cannot move.',
        },
        review: {
          type: 'boolean',
          description:
            'true to add a model review to the report, as advice. Leave it out for none.',
        },
      },
      required: ['repository', 'path', 'commit'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        contentHash: { type: 'string' },
        pullRequest: { type: 'string' },
      },
      required: ['name', 'contentHash', 'pullRequest'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['fetch'],
      destinations: ['repository'],
      amount: null,
      content: [],
      results: { name: 'untrusted', contentHash: 'owner_data', pullRequest: 'owner_data' },
    },
    execution: 'direct',
    run: (call) => runSkillVendor(context, queue, call),
  };
}

async function runSkillVendor(
  context: SkillVendorContext,
  queue: KeyedQueue,
  call: ToolCall,
): Promise<ToolOutcome> {
  const input = parseSkillVendorInput(call.input, context.source.refuseRepository);

  if (input.status === 'refused') {
    return { status: 'error', message: input.reason };
  }

  const reviewer = call.input['review'] === true ? context.readReviewer() : null;

  if (call.input['review'] === true && reviewer === null) {
    return {
      status: 'error',
      message: 'no review model runs in this deployment, so call again without review',
    };
  }

  const read = await context.source.readSkill(input.source, defaultSizeLimits);

  if (read.status === 'refused') {
    return { status: 'error', message: read.reason };
  }

  const parsed = parseVendoredSkill(input.source.path, read.skill.files);

  if (parsed.status === 'refused') {
    return { status: 'error', message: parsed.reason };
  }

  const checked = parsed.skill;
  const name = checked.name;
  const review = reviewer === null ? null : await runSkillVendorReview(reviewer, checked.files);

  const report = renderSkillVendorReport({
    files: checked.files,
    frontmatter: checked.frontmatter,
    signature: read.skill.signature,
    skipped: read.skill.skipped,
    review,
  });

  // A pull request write updates the branch and then the body, so two calls for one skill that
  // overlap would leave one call's files under the other's report.
  return queue(name, async (): Promise<ToolOutcome> => {
    const revision = await context.repo.readBaseRevision();

    const vendored = buildSkillVendorChange({
      version: checked,
      entry: {
        source: read.repository,
        path: input.source.path,
        commit: input.source.commit,
      },
      report,
      existing: await context.repo.readFolder(`skills/${name}`, revision),
      sizes: await context.repo.readFileSizes(revision),
      lock: await context.repo.readFile(skillsLockPath, revision),
      manifest: await context.repo.readFile(manifestPath, revision),
    });

    if (vendored.status === 'refused') {
      return { status: 'error', message: vendored.reason };
    }

    const pullRequest = await context.repo.writePullRequest(vendored.change, revision);

    return {
      status: 'ok',
      result: { name, contentHash: checked.skillHash, pullRequest: pullRequest.url },
    };
  });
}
