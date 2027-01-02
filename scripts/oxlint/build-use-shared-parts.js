import { isTestCode } from './is-test-code.js';

const partsByElement = new Map([
  ['button', 'Pressable'],
  ['select', 'Select'],
  ['textarea', 'TextArea'],
  ['dialog', 'Dialog'],
  ['input', 'TextField, TickRow or Radio'],
]);

const leftBorders = new Set([
  'borderLeft',
  'borderLeftWidth',
  'borderInlineStart',
  'borderInlineStartWidth',
]);

// A screen that draws its own control drifts from every other screen, in its look, its touch size and
// its keyboard. The design system draws each one once.
export function buildUseSharedParts() {
  return {
    meta: {
      type: 'problem',
      messages: {
        drawn:
          'A feature draws no `<{{element}}>` of its own. Use {{part}} from `@heynixie/design-system`, and extend the part when it lacks something.',
        stripe:
          'A coloured stripe down a left edge means nothing here. Say what the thing is with a Badge or a Notice from `@heynixie/design-system`.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      const file = (context.physicalFilename ?? context.filename).replaceAll('\\', '/');
      const isFeature = file.includes('/apps/web/src/features/');

      return {
        JSXOpeningElement(node) {
          const element = node.name.type === 'JSXIdentifier' ? node.name.name : '';
          const part = partsByElement.get(element);

          if (isFeature && part !== undefined && !isFilePicker(node)) {
            context.report({ node, messageId: 'drawn', data: { element, part } });
          }
        },
        Property(node) {
          const name = node.key.type === 'Identifier' ? node.key.name : node.key.value;

          if (leftBorders.has(name) && isWide(node.value)) {
            context.report({ node, messageId: 'stripe' });
          }
        },
      };
    },
  };
}

// No part draws a file picker, because a button opens a hidden one.
function isFilePicker(node) {
  return node.attributes.some(
    (attribute) =>
      attribute.type === 'JSXAttribute' &&
      attribute.name.name === 'type' &&
      attribute.value?.value === 'file',
  );
}

// A width can be one value, or one value for each window size.
function isWide(value) {
  if (value.type === 'ObjectExpression') {
    return value.properties.some(
      (property) => property.type === 'Property' && isWide(property.value),
    );
  }

  return Number(/^\d+/u.exec(String(value.value))?.[0] ?? 0) > 1;
}
