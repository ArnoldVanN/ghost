import { RestError } from "../rest.ts";
import { other, SIDE_NAME, type Side } from "../side.ts";
import type { Link } from "../store.ts";
import type { SyncContext } from "./context.ts";
import { syncIssue } from "./issues.ts";
import { done, skipped } from "./write.ts";

const SIDES: Side[] = ["ghost", "github"];

/** Both hosts read and write pins over GraphQL alone. */
const ISSUE =
  "query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issue(number: $number) { id isPinned } } }";
const PINNED =
  "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { pinnedIssues(first: 10) { nodes { issue { number } } } } }";
const PIN =
  "mutation($id: ID!) { pinIssue(input: { issueId: $id }) { clientMutationId } }";
const UNPIN =
  "mutation($id: ID!) { unpinIssue(input: { issueId: $id }) { clientMutationId } }";

const numberOn = (link: Link, side: Side) =>
  Number(side === "ghost" ? link.ghostId : link.githubId);

/** The host understood and said no: GraphQL answers a refusal with a 200 carrying errors, a missing permission with a 403. */
const isRefusal = (error: unknown): error is RestError =>
  error instanceof RestError && [200, 403].includes(error.status);

/** The app may not do this, which granting it the permission changes without either pin moving. */
const isForbidden = ({ status, body }: RestError) =>
  status === 403 ||
  (Array.isArray(body) && body.some(({ type }) => type === "FORBIDDEN"));

async function readPin(ctx: SyncContext, side: Side, number: number) {
  try {
    const { repository } = await ctx.rest[side].graphql<{
      repository: { issue: { id: string; isPinned: boolean } | null } | null;
    }>(ISSUE, { ...ctx.repo[side], number });
    return repository?.issue ?? null;
  } catch (error) {
    // An issue deleted since, or a number that is a pull request's.
    if (isRefusal(error)) return null;
    throw error;
  }
}

const agree = (
  ctx: SyncContext,
  link: Link,
  pinned: boolean | Record<Side, boolean>,
) =>
  ctx.store.saveLink({
    ...link,
    synced: {
      ...link.synced,
      pinned: typeof pinned === "boolean" ? pinned : { differ: pinned },
    },
  });

/** Pins or unpins the counterpart of issue `number`, as it now is on `from`. A host that refuses, most often because its three places are taken, keeps what it has: the two are agreed to differ, so no later pass tries again until someone changes either. A missing permission settles nothing, so every reconcile tries again until it is granted. */
export async function syncPin(ctx: SyncContext, from: Side, number: number) {
  const to = other(from);
  const find = () =>
    ctx.store.findLink(ctx.sync.id, "issue", from, String(number));
  let link = await find();
  if (!link) {
    await syncIssue(ctx, from, number);
    link = await find();
  }
  if (!link) return;
  const counterpart = numberOn(link, to);
  const [source, target] = await Promise.all([
    readPin(ctx, from, number),
    readPin(ctx, to, counterpart),
  ]);
  if (!source || !target) return;

  if (source.isPinned !== target.isPinned) {
    const what = `${SIDE_NAME[to]} issue #${counterpart}`;
    try {
      await ctx.rest[to].graphql(source.isPinned ? PIN : UNPIN, {
        id: target.id,
      });
    } catch (error) {
      if (!isRefusal(error)) throw error;
      await skipped(
        ctx,
        to,
        "issue",
        `Could not ${source.isPinned ? "pin" : "unpin"} ${what}`,
        error,
      );
      if (isForbidden(error)) return;
      const kept = { [from]: source.isPinned, [to]: target.isPinned };
      await agree(ctx, link, kept as Record<Side, boolean>);
      return;
    }
    await done(
      ctx,
      to,
      "issue",
      `${source.isPinned ? "Pinned" : "Unpinned"} ${what}`,
    );
  }
  await agree(ctx, link, source.isPinned);
}

/** Catches up on pins whose webhook was missed, for issues both sides have. The side that left what was last agreed is the one that changed; with nothing agreed yet, a pin wins over its absence. */
export async function reconcilePins(ctx: SyncContext) {
  // Those agreed to be pinned too: one unpinned on both sides since is in neither list.
  const links = new Map(
    (await ctx.store.listPinnedLinks(ctx.sync.id)).map((link) => [
      link.ghostId,
      link,
    ]),
  );
  const pinned = { ghost: new Set<number>(), github: new Set<number>() };
  for (const side of SIDES) {
    const { repository } = await ctx.rest[side].graphql<{
      repository: {
        pinnedIssues: { nodes: { issue: { number: number } }[] };
      } | null;
    }>(PINNED, { ...ctx.repo[side] });
    for (const { issue } of repository?.pinnedIssues.nodes ?? []) {
      pinned[side].add(issue.number);
      const link = await ctx.store.findLink(
        ctx.sync.id,
        "issue",
        side,
        String(issue.number),
      );
      if (link) links.set(link.ghostId, link);
    }
  }

  const changed: { from: Side; number: number; isPinned: boolean }[] = [];
  for (const link of links.values()) {
    const now = {
      ghost: pinned.ghost.has(numberOn(link, "ghost")),
      github: pinned.github.has(numberOn(link, "github")),
    };
    const agreed = link.synced?.pinned;
    if (now.ghost === now.github) {
      if (agreed !== now.ghost) await agree(ctx, link, now.ghost);
      continue;
    }
    const before = (side: Side) =>
      typeof agreed === "object" && agreed && "differ" in agreed
        ? agreed.differ[side]
        : (agreed ?? false);
    const from = SIDES.find((side) => now[side] !== before(side));
    if (from)
      changed.push({ from, number: numberOn(link, from), isPinned: now[from] });
  }
  // Unpins first, so the places they free are there for the pins.
  changed.sort((a, b) => Number(a.isPinned) - Number(b.isPinned));
  for (const { from, number } of changed) await syncPin(ctx, from, number);
}
