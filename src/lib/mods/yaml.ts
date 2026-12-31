export type YamlValue = string | YamlValue[] | { [key: string]: YamlValue };

interface Line {
  indent: number;
  text: string;
}

const stripComment = (line: string): string => {
  let quote = '';
  for (let index = 0; index < line.length; index++) {
    const char = line.charAt(index);
    if (quote) {
      if (char === quote) quote = '';
    } else if ((char === '"' || char === "'") && /^$|[\s[{,:-]/.test(line.charAt(index - 1))) {
      quote = char;
    } else if (char === '#' && /^$|\s/.test(line.charAt(index - 1))) {
      return line.slice(0, index);
    }
  }
  return line;
};

const toLines = (text: string): Line[] =>
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(line => stripComment(line).trimEnd())
    .filter(line => line.trim() !== '' && !/^(---|\.\.\.|%)/.test(line))
    .map(line => ({ indent: line.length - line.trimStart().length, text: line.trim() }));

const parseScalar = (text: string): string => {
  const quoted = /^(['"])(.*)\1$/s.exec(text);
  if (!quoted) return text;
  const body = quoted[2] ?? '';
  return quoted[1] === "'" ? body.replaceAll("''", "'") : body.replace(/\\(["\\])/g, '$1');
};

const splitFlow = (body: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const char of body) {
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '[' || char === '{') depth++;
    else if (char === ']' || char === '}') depth--;
    if (char === ',' && depth === 0 && !quote) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  return [...parts, current].map(part => part.trim()).filter(part => part !== '');
};

const splitEntry = (text: string): [string, string] | undefined => {
  const match = /^(?:("[^"]*"|'[^']*')\s*:\s*|([^'"[{].*?)\s*:(?:\s+|$))(.*)$/s.exec(text);
  const key = match?.[1] ?? match?.[2];
  return key === undefined ? undefined : [parseScalar(key), match?.[3] ?? ''];
};

const parseInline = (text: string): YamlValue => {
  if (text.startsWith('[') && text.endsWith(']'))
    return splitFlow(text.slice(1, -1)).map(parseInline);
  if (text.startsWith('{') && text.endsWith('}'))
    return Object.fromEntries(
      splitFlow(text.slice(1, -1))
        .map(splitEntry)
        .filter(entry => entry !== undefined)
        .map(([key, value]) => [key, parseInline(value)]),
    );
  return parseScalar(text);
};

const isItem = (line: Line | undefined): line is Line =>
  line !== undefined && /^-(\s|$)/.test(line.text);

class BlockParser {
  private position = 0;

  constructor(private readonly lines: Line[]) {}

  parse(): YamlValue {
    const [first] = this.lines;
    if (!first) return '';
    if (!first.text.startsWith('{')) return this.block(first.indent);
    this.position++;
    return this.inline(first.text, first.indent);
  }

  private block(indent: number): YamlValue {
    return isItem(this.lines[this.position]) ? this.sequence(indent) : this.mapping(indent);
  }

  private sequence(indent: number): YamlValue[] {
    const items: YamlValue[] = [];
    for (let line = this.lines[this.position]; isItem(line); line = this.lines[this.position]) {
      if (line.indent !== indent) break;
      this.position++;
      items.push(this.inline(line.text.slice(1).trim(), indent));
    }
    return items;
  }

  private mapping(indent: number): Record<string, YamlValue> {
    const entries: [string, YamlValue][] = [];
    for (let line = this.lines[this.position]; line; line = this.lines[this.position]) {
      if (line.indent < indent) break;
      this.position++;
      const entry = line.indent === indent ? splitEntry(line.text) : undefined;
      if (entry) entries.push([entry[0], this.value(entry[1], indent)]);
    }
    return Object.fromEntries(entries);
  }

  private value(text: string, indent: number): YamlValue {
    if (text !== '') return this.inline(text, indent);
    const next = this.lines[this.position];
    if (!next || next.indent < indent || (next.indent === indent && !isItem(next))) return '';
    return this.block(next.indent);
  }

  private inline(text: string, indent: number): YamlValue {
    let joined = text;
    for (let next = this.lines[this.position]; next; next = this.lines[this.position]) {
      const flowOpen = /^[[{]/.test(joined) && !/[\]}]$/.test(joined);
      if (next.indent <= indent && !flowOpen) break;
      joined += ` ${next.text}`;
      this.position++;
    }
    return parseInline(joined);
  }
}

export const parseYaml = (text: string): YamlValue => new BlockParser(toLines(text)).parse();
