import { describe, expect, it } from "bun:test";

import { highlightLines } from "./highlight";

const coloured = async () =>
  (await highlightLines("const a = 1", "a.ts"))[0]!.length > 1;

/** The highlighter is one for the whole process, so a name it cannot resolve must leave it working for every other file. */
describe("highlightLines", () => {
  it("reads a name every object inherits as plain text", async () => {
    for (const name of [
      "constructor",
      "__proto__",
      "a.constructor",
      "a.__proto__",
      "a.toString",
    ]) {
      const [line] = await highlightLines("const a = 1", name);
      expect([name, line!.map((token) => token.content)]).toEqual([
        name,
        ["const a = 1"],
      ]);
    }
    expect(await coloured()).toBe(true);
  });

  it("survives one named by a fence inside a Markdown file", async () => {
    for (const name of ["constructor", "__proto__", "valueOf"])
      await highlightLines(`\`\`\`${name}\nx\n\`\`\`\n`, "README.md");
    expect(await coloured()).toBe(true);
  });

  it("still colours a known language inside a Markdown file", async () => {
    const lines = await highlightLines(
      "```ts\nconst a = 1\n```\n",
      "README.md",
    );
    expect(lines[1]!.length).toBeGreaterThan(1);
  });
});
