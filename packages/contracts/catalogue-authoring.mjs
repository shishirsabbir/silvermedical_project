export function productSlug(name) {
  return name.replace(/(?:™|®|©|℠|ᵀᴹ|ˢᴹ)/gu, '').normalize('NFKD')
    .replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 96).replace(/-$/, '');
}

export function webUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\s\p{Cc}]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export const containedPackLevels = {
  pair: ['each'],
  pack: ['each', 'pair'],
  box: ['each', 'pair', 'pack'],
  case: ['box', 'pack', 'pair', 'each'],
  pallet: ['case', 'box', 'pack'],
};

const blockTypes = ['paragraph', 'heading', 'orderedList', 'bulletList'];
const inlineTypes = ['text', 'hardBreak'];
const childrenOf = {
  doc: blockTypes,
  listItem: blockTypes,
  orderedList: ['listItem'],
  bulletList: ['listItem'],
  paragraph: inlineTypes,
  heading: inlineTypes,
};

export function productDescription(value) {
  if (value === null) return { content: null, text: '' };
  const paragraphs = [];
  let visited = 0;
  let length = 0;
  function invalid() {
    throw new Error('Description contains unsupported formatting.');
  }
  function visit(node, allowed, depth) {
    if (depth > 16 || ++visited > 1500) throw new Error('Description has too many formatting elements.');
    if (!node || !allowed.includes(node.type)) invalid();
    const { type } = node;
    if (type === 'hardBreak') return { type };
    if (type === 'text') {
      if (typeof node.text !== 'string' || !node.text) invalid();
      length += node.text.length;
      if (length > 4000) throw new Error('Use up to 4,000 characters in the description.');
      if (node.marks !== undefined && (!Array.isArray(node.marks) || node.marks.length > 3)) invalid();
      const marks = node.marks?.map(mark => {
        if (mark?.type === 'bold' || mark?.type === 'italic') return { type: mark.type };
        if (mark?.type !== 'link') invalid();
        const href = webUrl(mark.attrs?.href);
        if (!href || href.length > 2048) throw new Error('Description links must use a valid HTTP or HTTPS address.');
        return { type: 'link', attrs: { href } };
      });
      if (marks && new Set(marks.map(mark => mark.type)).size !== marks.length) invalid();
      return { type, text: node.text, ...(marks?.length ? { marks } : {}) };
    }
    const nodes = node.content ?? [];
    if (!Array.isArray(nodes)) invalid();
    const content = nodes.map(child => visit(child, childrenOf[type], depth + 1));
    const result = { type, ...(content.length ? { content } : {}) };
    if (type === 'paragraph' || type === 'heading')
      paragraphs.push(content.map(child => child.text ?? '\n').join(''));
    if (type === 'heading') {
      if (![2, 3].includes(node.attrs?.level)) invalid();
      result.attrs = { level: node.attrs.level };
    }
    if (type === 'orderedList') {
      const start = node.attrs?.start ?? 1;
      if (!Number.isInteger(start) || start < 1 || start > 10000) invalid();
      result.attrs = { start };
    }
    if (['bulletList', 'orderedList'].includes(type) && !content.length) invalid();
    if (type === 'listItem' && content[0]?.type !== 'paragraph') invalid();
    return result;
  }
  const content = visit(value, ['doc'], 0);
  const text = paragraphs.join('\n').trim();
  if (text.length > 4000) throw new Error('Use up to 4,000 characters in the description.');
  return { content: text ? content : null, text };
}
