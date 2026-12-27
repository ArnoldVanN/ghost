import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/issues/pin-actions", () => ({
  pinIssue: async () => ({}),
  unpinIssue: async () => ({}),
}));

const { PinnedThreads } = await import("./pinned-threads");

const thread = (number: number, state: "open" | "closed" | "merged") => ({
  number,
  title: `Thread ${number}`,
  state,
  authorUsername: "ada",
  authorName: "Ada",
  commentCount: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
});
const render = (props: Partial<Parameters<typeof PinnedThreads>[0]> = {}) =>
  renderToStaticMarkup(
    <PinnedThreads
      username="acme"
      repo="app"
      pinned={[thread(7, "open"), thread(3, "closed")]}
      isPullRequest={false}
      canPin={false}
      {...props}
    />,
  );

describe("PinnedThreads", () => {
  test("links each issue in pinned order", () => {
    const html = render();
    expect(html).toContain('aria-label="Pinned issues"');
    expect(html.match(/\/acme\/app\/(?:issues|pull)\/\d+/g)).toEqual([
      "/acme/app/issues/7",
      "/acme/app/issues/3",
    ]);
  });

  test("links pull requests to their own pages", () => {
    const html = render({
      isPullRequest: true,
      pinned: [thread(9, "merged")],
    });
    expect(html).toContain('aria-label="Pinned pull requests"');
    expect(html).toContain("/acme/app/pull/9");
  });

  test("offers the menu only to those who can pin", () => {
    expect(render()).not.toContain("Pin options");
    expect(render({ canPin: true })).toContain("Pin options for #7");
  });

  test("is nothing without pins", () => {
    expect(render({ pinned: [] })).toBe("");
  });
});
