import type { OfferedTool } from '@heynixie/agent';
import { defineFeature, done, isUseAllowed } from '@heynixie/kernel';
import type { UseLimit } from '@heynixie/kernel';
import { z } from 'zod';

const ACCOUNTS = ['home', 'allotment'] as const;
const jsonObject = z.record(z.string(), z.json());
const letter = z.object({ words: z.string().describe('What to write.') });

// A stand-in for mail over several connected accounts. Work that may use one account never reads of
// the choice.
export function buildPostFeature(posted: string[]) {
  const kit = defineFeature()({ name: 'post', subjects: {}, migrations: [] });

  const write = kit.operation({
    description: 'Writes a letter from an account.',
    input: letter.extend({ account: z.enum(ACCOUNTS).describe('The account to write from.') }),
    output: z.null(),
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [{ type: 'post.account', id: input.account }],
    }),
    describe: () => ({ sentence: 'Write a letter', fields: [] }),
    apply: (_tx, input) => {
      posted.push(`${input.account}: ${input.words}`);

      return done(null);
    },
  });

  return {
    feature: kit.feature({ operations: { 'post.write': write } }),
    offerTools: (onlyUses: readonly UseLimit[]): Promise<readonly OfferedTool[]> => {
      const accounts = ACCOUNTS.filter((id) =>
        isUseAllowed(onlyUses, { type: 'post.account', id }),
      );

      const [only] = accounts;
      const isOne = accounts.length === 1 && only !== undefined;
      const schema = isOne ? letter : letter.extend({ account: z.enum(accounts) });

      const tool = {
        name: 'post_write',
        description: 'Writes a letter from an account.',
        inputSchema: jsonObject.parse(z.toJSONSchema(schema)),
        fixed: isOne ? { account: only } : {},
      };

      const tools = accounts.length === 0 ? [] : [tool];

      return Promise.resolve(tools);
    },
  };
}
