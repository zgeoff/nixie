import { isTestCode } from './is-test-code.js';
import { pickRepoPath } from './pick-repo-path.js';
import { readDeclaredNames } from './read-declared-names.js';

// Code can hold another package's operation, event kind or subject type in a string only when its own
// package depends on that one. The import check sees no string, so this one does.
export function buildDeclaredNames() {
  let names = null;

  return {
    meta: {
      type: 'problem',
      messages: {
        undeclared:
          '`{{name}}` belongs to modules/{{owner}}, and {{namer}} does not depend on it. Let the owner declare the name and pass it in, such as through the port or the option that this code already takes.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      names ??= readDeclaredNames();

      const namer = names.readNamer(pickRepoPath(context));

      if (namer === null) {
        return {};
      }

      const check = (node, text) => {
        const owner = names.findOwner(text);

        if (owner !== null && !namer.mayName.has(owner)) {
          context.report({
            node,
            messageId: 'undeclared',
            data: { name: text, owner, namer: namer.name },
          });
        }
      };

      return {
        Literal: (node) => {
          if (typeof node.value === 'string') {
            check(node, node.value);
          }
        },
        TemplateElement: (node) => {
          check(node, node.value.cooked ?? node.value.raw);
        },
      };
    },
  };
}
