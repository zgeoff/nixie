// The global under its own name, or as a property of globalThis.
export function isGlobal(node, name) {
  if (node.type === 'Identifier') {
    return node.name === name;
  }

  return (
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'globalThis' &&
    pickPropertyName(node) === name
  );
}

// the property a member expression names, or null when a variable picks it
export function pickPropertyName(node) {
  return node.computed && node.property.type !== 'Literal' ? null : pickName(node.property);
}

export function pickName(node) {
  if (node.type === 'Identifier') {
    return node.name;
  }

  return node.type === 'Literal' ? node.value : null;
}
