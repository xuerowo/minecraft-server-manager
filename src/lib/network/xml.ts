export interface XmlNode {
  name: string;
  text: string;
  children: XmlNode[];
}

const MAX_DEPTH = 32;
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decodeEntities = (text: string): string =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (match, hex, decimal, name) => {
    if (name) return NAMED_ENTITIES[name as string] ?? match;
    const code = hex ? parseInt(hex as string, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

const localName = (tag: string): string => {
  const name = /^[^\s/>]+/.exec(tag)?.[0] ?? '';
  return name.slice(name.indexOf(':') + 1);
};

const findTagEnd = (source: string, start: number): number => {
  let quote = '';
  for (let index = start; index < source.length; index++) {
    const char = source.charAt(index);
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '>') return index;
  }
  throw new SyntaxError('unterminated tag');
};

const skipPast = (source: string, marker: string, start: number): number => {
  const index = source.indexOf(marker, start);
  if (index < 0) throw new SyntaxError(`missing ${marker}`);
  return index + marker.length;
};

export const parseXml = (source: string): XmlNode => {
  const document: XmlNode = { name: '', text: '', children: [] };
  const stack = [document];
  let position = 0;

  while (position < source.length) {
    const current = stack.at(-1);
    if (!current) throw new SyntaxError('unexpected closing tag');
    const open = source.indexOf('<', position);
    if (open < 0) break;
    current.text += decodeEntities(source.slice(position, open));

    if (source.startsWith('<!--', open)) position = skipPast(source, '-->', open + 4);
    else if (source.startsWith('<![CDATA[', open)) {
      position = skipPast(source, ']]>', open);
      current.text += source.slice(open + 9, position - 3);
    } else if (source.startsWith('<?', open)) position = skipPast(source, '?>', open);
    else if (source.startsWith('<!', open)) throw new SyntaxError('document types are not allowed');
    else {
      const end = findTagEnd(source, open + 1);
      const tag = source.slice(open + 1, end);
      position = end + 1;
      if (tag.startsWith('/')) {
        if (stack.length === 1 || localName(tag.slice(1)) !== current.name)
          throw new SyntaxError('mismatched closing tag');
        current.text = current.text.trim();
        stack.pop();
      } else {
        const node: XmlNode = { name: localName(tag), text: '', children: [] };
        current.children.push(node);
        if (!tag.endsWith('/')) stack.push(node);
        if (stack.length > MAX_DEPTH) throw new SyntaxError('nested too deeply');
      }
    }
  }

  const [root] = document.children;
  if (!root || stack.length !== 1) throw new SyntaxError('incomplete document');
  return root;
};

export const childText = (node: XmlNode, name: string): string =>
  node.children.find(child => child.name === name)?.text ?? '';

export const findAll = (node: XmlNode, name: string): XmlNode[] => [
  ...(node.name === name ? [node] : []),
  ...node.children.flatMap(child => findAll(child, name)),
];
