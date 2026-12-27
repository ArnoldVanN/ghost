import { describe, expect, test } from "bun:test";
import type { FakeRest } from "../lib/fake-rest.ts";
import { testContext } from "../lib/test-context.ts";
import { RateLimitedError, RestError } from "../rest.ts";
import type { Side } from "../side.ts";
import type { SyncedFields } from "../store.ts";
import { reconcilePins, syncPin } from "./pins.ts";

/** A host's pins behind the GraphQL both hosts speak, holding at most three as both do. */
function pinning(pins: number[], known: number[]) {
  const pinned = new Set(pins);
  return {
    pinned,
    routes: {
      "GRAPHQL pinnedIssues": () => ({
        repository: {
          pinnedIssues: {
            nodes: [...pinned].map((number) => ({ issue: { number } })),
          },
        },
      }),
      "GRAPHQL isPinned": (body: unknown) => {
        const { number } = body as { number: number };
        if (!known.includes(number))
          throw new RestError(200, [{ message: "Could not resolve" }]);
        return {
          repository: {
            issue: { id: `I_${number}`, isPinned: pinned.has(number) },
          },
        };
      },
      "GRAPHQL unpinIssue": (body: unknown) => {
        pinned.delete(Number((body as { id: string }).id.slice(2)));
        return {};
      },
      "GRAPHQL pinIssue": (body: unknown) => {
        if (pinned.size >= 3)
          throw new RestError(200, [{ message: "Maximum 3 pinned issues" }]);
        pinned.add(Number((body as { id: string }).id.slice(2)));
        return {};
      },
    },
  };
}

/** Ghost issues 1 to 4 are GitHub's 11 to 14. */
async function world(
  pins: Record<Side, number[]>,
  agreed: Record<number, SyncedFields | null> = {},
) {
  const ghost = pinning(pins.ghost, [1, 2, 3, 4]);
  const github = pinning(pins.github, [11, 12, 13, 14]);
  const ctx = testContext({ ghost: ghost.routes, github: github.routes });
  for (const number of [1, 2, 3, 4])
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "issue",
      ghostId: String(number),
      githubId: String(number + 10),
      ghostRestId: null,
      synced: agreed[number] ?? { title: "kept" },
    });
  const agreedOn = async (number: number) =>
    (await ctx.store.findLink(ctx.sync.id, "issue", "ghost", String(number)))
      ?.synced;
  return {
    ctx,
    ghost: ghost.pinned,
    github: github.pinned,
    agreedOn,
    log: () => ctx.store.activity.map((a) => [a.direction, a.summary]),
  };
}
const mutations = (rest: FakeRest) =>
  rest.calls.filter(({ path }) => /pinIssue$/.test(path)).length;

describe("syncPin", () => {
  test("copies a pin and an unpin, either way, and remembers what was agreed", async () => {
    const w = await world(
      { ghost: [1], github: [12] },
      { 2: { pinned: true } },
    );
    await syncPin(w.ctx, "ghost", 1);
    expect([...w.github].sort()).toEqual([11, 12]);
    expect(await w.agreedOn(1)).toEqual({ title: "kept", pinned: true });

    await syncPin(w.ctx, "ghost", 2);
    expect([...w.github]).toEqual([11]);
    expect(await w.agreedOn(2)).toEqual({ pinned: false });

    w.github.add(13);
    await syncPin(w.ctx, "github", 13);
    expect([...w.ghost]).toEqual([1, 3]);
    expect(w.log()).toEqual([
      ["github", "Pinned GitHub issue #11"],
      ["github", "Unpinned GitHub issue #12"],
      ["ghost", "Pinned Ghost issue #3"],
    ]);
  });

  test("writes nothing when both sides already agree", async () => {
    const w = await world({ ghost: [1], github: [11] });
    await syncPin(w.ctx, "ghost", 1);
    expect(mutations(w.ctx.ghost) + mutations(w.ctx.github)).toBe(0);
    expect(w.log()).toEqual([]);
  });

  test("leaves both as they are when the other side has no place left, and says so once", async () => {
    const w = await world({ ghost: [4], github: [11, 12, 13] });
    await syncPin(w.ctx, "ghost", 4);
    expect([...w.github]).toEqual([11, 12, 13]);
    expect(await w.agreedOn(4)).toMatchObject({
      pinned: { differ: { ghost: true, github: false } },
    });
    const [entry] = w.ctx.store.activity;
    expect(entry).toMatchObject({
      direction: "github",
      summary: "Could not pin GitHub issue #14",
      error: "200 Maximum 3 pinned issues",
    });

    // GitHub's three go the other way as far as Ghost has places, and then it is settled.
    await reconcilePins(w.ctx);
    expect([...w.ghost]).toEqual([4, 1, 2]);
    const settled = w.log();
    await reconcilePins(w.ctx);
    expect(w.log()).toEqual(settled);
    expect([...w.github]).toEqual([11, 12, 13]);
    expect(mutations(w.ctx.github)).toBe(1);
  });

  for (const refusal of [
    new RestError(403, { message: "Resource not accessible by integration" }),
    new RestError(200, [
      { type: "FORBIDDEN", message: "Resource not accessible by integration" },
    ]),
  ])
    test(`tries again once a missing permission is granted (${refusal.status})`, async () => {
      const w = await world({ ghost: [1], github: [] });
      const pin = w.ctx.github.routes["GRAPHQL pinIssue"]!;
      w.ctx.github.routes["GRAPHQL pinIssue"] = () => {
        throw refusal;
      };
      await syncPin(w.ctx, "ghost", 1);
      expect(w.log()).toEqual([["github", "Could not pin GitHub issue #11"]]);
      expect(await w.agreedOn(1)).toEqual({ title: "kept" });

      w.ctx.github.routes["GRAPHQL pinIssue"] = pin;
      await reconcilePins(w.ctx);
      expect([...w.github]).toEqual([11]);
    });

  test("skips an issue that is gone, and lets a rate limit through", async () => {
    const w = await world({ ghost: [], github: [] });
    await w.ctx.store.saveLink({
      syncId: w.ctx.sync.id,
      kind: "issue",
      ghostId: "9",
      githubId: "19",
      ghostRestId: null,
    });
    await syncPin(w.ctx, "ghost", 9);
    expect(w.log()).toEqual([]);

    w.ghost.add(1);
    w.ctx.github.routes["GRAPHQL pinIssue"] = () => {
      throw new RateLimitedError(403, 60_000);
    };
    await expect(syncPin(w.ctx, "ghost", 1)).rejects.toThrow(RateLimitedError);
  });
});

describe("reconcilePins", () => {
  test("follows the side that left what was agreed, and prefers a pin when nothing was", async () => {
    const w = await world(
      { ghost: [1, 2], github: [11, 13] },
      { 1: { pinned: true }, 2: { pinned: true }, 3: { pinned: false } },
    );
    // 2 was unpinned on GitHub and 3 pinned there while no webhook came through.
    await reconcilePins(w.ctx);
    expect([...w.ghost].sort()).toEqual([1, 3]);
    expect([...w.github].sort()).toEqual([11, 13]);

    w.ghost.add(4);
    await reconcilePins(w.ctx);
    expect([...w.github].sort()).toEqual([11, 13, 14]);
  });

  test("notes an unpin made on both sides, so a later pin is not undone", async () => {
    const w = await world(
      { ghost: [], github: [] },
      {
        1: { pinned: true },
        2: { pinned: { differ: { ghost: true, github: false } } },
      },
    );
    await reconcilePins(w.ctx);
    expect(await w.agreedOn(1)).toEqual({ pinned: false });
    expect(await w.agreedOn(2)).toEqual({ pinned: false });

    w.ghost.add(1);
    await reconcilePins(w.ctx);
    expect([...w.ghost]).toEqual([1]);
    expect([...w.github]).toEqual([11]);
  });

  test("frees places before filling them", async () => {
    const w = await world(
      { ghost: [2, 3, 4], github: [11, 12, 13] },
      { 1: { pinned: true }, 2: { pinned: true }, 3: { pinned: true } },
    );
    await reconcilePins(w.ctx);
    expect([...w.github].sort()).toEqual([12, 13, 14]);
  });

  test("leaves a pinned issue only one side has alone", async () => {
    const w = await world({ ghost: [], github: [77] });
    await reconcilePins(w.ctx);
    expect(mutations(w.ctx.ghost) + mutations(w.ctx.github)).toBe(0);
  });
});
