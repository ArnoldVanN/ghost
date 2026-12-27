import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { getOperationAST, parse } from 'graphql';
import { describe, expect, it } from 'vitest';

import { tooCostly, tooManyFields } from './query-cost.js';

const judge = (query: string, variables: Record<string, unknown> = {}) => {
  const document = parse(query);
  return (
    tooManyFields(document) ??
    tooCostly(document, getOperationAST(document)!.selectionSet, variables)
  );
};
const aliases = (count: number, field: string) =>
  Array.from({ length: count }, (_, i) => `a${i}: ${field}`).join(' ');

describe('query cost', () => {
  it('refuses more fields than any client needs, spelled out or through fragments', () => {
    expect(judge(`{ ${aliases(2000, 'viewer')} }`)).toBeNull();
    expect(judge(`{ ${aliases(2001, 'viewer')} }`)).toMatch(/2001 fields/);
    expect(
      judge(
        `{ ${aliases(50, 'node(id: "x") { ...F }')} } fragment F on Node { ${aliases(50, 'id')} }`,
      ),
    ).toMatch(/2550 fields/);
  });

  it('costs fragments that spread one another twice without walking each spread', () => {
    const chain = Array.from(
      { length: 60 },
      (_, i) => `fragment F${i} on Node { ...F${i + 1} ...F${i + 1} }`,
    ).join('\n');
    expect(
      judge(`{ node(id: "x") { ...F0 } } ${chain} fragment F60 on Node { id }`),
    ).toMatch(/fields/);
  });

  it('refuses nesting deeper than any client needs', () => {
    const nested = (depth: number) =>
      `{ ${'parent { '.repeat(depth - 1)}id${' }'.repeat(depth - 1)} }`;
    expect(judge(nested(25))).toBeNull();
    expect(judge(nested(26))).toMatch(/depth of 26/);
  });

  it('multiplies nested pages out, as GitHub does', () => {
    const pages = (first: string) =>
      `query($n: Int = 100) { a(first: 100) { nodes { b(last: 100) { nodes { c(first: ${first}) { nodes { id } } } } } } }`;
    expect(judge(pages('40'))).toBeNull();
    expect(judge(pages('100'))).toMatch(
      /up to 1,010,100 possible nodes which exceeds the maximum limit of 500,000/,
    );
    expect(judge(pages('$n'), { n: 100 })).toMatch(/possible nodes/);
  });

  it('lets through every query real gh was recorded sending', () => {
    const directory = path.resolve(
      import.meta.dirname,
      '../../../test/fixtures/gh-capture',
    );
    let queries = 0;
    const visitQueries = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(visitQueries);
      if (typeof value !== 'object' || value === null) return;
      const { query, variables } = value as Record<string, unknown>;
      if (
        typeof query === 'string' &&
        /^(?:query|mutation|fragment|\{)/.test(query)
      ) {
        queries++;
        expect([
          query.slice(0, 80),
          judge(query, (variables ?? {}) as Record<string, unknown>),
        ]).toEqual([query.slice(0, 80), null]);
      }
      Object.values(value).forEach(visitQueries);
    };
    for (const file of readdirSync(directory).filter((name) =>
      name.endsWith('.json'),
    ))
      visitQueries(
        JSON.parse(readFileSync(path.join(directory, file), 'utf8')),
      );
    expect(queries).toBeGreaterThan(20);
  });
});
