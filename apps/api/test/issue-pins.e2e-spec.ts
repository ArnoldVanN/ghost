import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { type Database, schema } from '@ghost/db';
import type { INestApplication } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DATABASE } from '../src/database/database.module.js';
import { hasBackends, signUp, startApp } from './harness.js';

type Account = Awaited<ReturnType<typeof signUp>> & { username: string };

/** Pins: a few issues and a few pull requests kept above their lists, set by those who can write and seen by everyone. */
describe.skipIf(!hasBackends)('pinned issues and pull requests', () => {
  let app: INestApplication;
  let owner: Account;
  let outsider: Account;
  let repo: string;
  let work: string;
  let issues: number[];
  let pulls: number[];
  const stamp = Date.now();
  let repositories = 0;
  const api = () => request(app.getHttpServer());
  const db = () => app.get<Database>(DATABASE);
  const at = (suffix: string) => `/api/repositories/${repo}/issues${suffix}`;

  const pin = (number: number, body: object = {}, who = owner) =>
    api()
      .put(at(`/${number}/pin`))
      .set('cookie', who.cookie)
      .send(body);
  const unpin = (number: number, who = owner) =>
    api()
      .delete(at(`/${number}/pin`))
      .set('cookie', who.cookie);
  const pinned = async (pullRequests = false) =>
    (
      await api()
        .get(at('/pinned'))
        .query(pullRequests ? { pullRequests } : {})
        .expect(200)
    ).body.pinned as { number: number; title: string; state: string }[];
  const numbers = async (pullRequests = false) =>
    (await pinned(pullRequests)).map(({ number }) => number);
  const graphql = async (query: string, variables: object = {}, who = owner) =>
    (
      await api()
        .post('/api/graphql')
        .set('authorization', `token ${who.key}`)
        .send({ query, variables })
    ).body;
  const nodeId = async (number: number) =>
    (
      await graphql(
        `query($number: Int!) { repository(owner: "${owner.username}", name: "${repo.split('/')[1]}") { issueOrPullRequest(number: $number) { ...on Issue { id } ...on PullRequest { id } } } }`,
        { number },
      )
    ).data.repository.issueOrPullRequest.id as string;

  beforeAll(async () => {
    let origin: string;
    ({ app, origin } = await startApp());
    const account = async (name: string) => {
      const username = `${name}${stamp}`;
      return { ...(await signUp(app, username)), username };
    };
    owner = await account('pinowner');
    outsider = await account('pinoutsider');
    work = mkdtempSync(path.join(tmpdir(), 'ghost-e2e-pins-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args],
        { cwd: work },
      );
    git('init', '-q', '-b', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'first');
    const heads = [1, 2, 3, 4].map((n) => `topic-${n}`);
    for (const head of heads) {
      git('checkout', '-q', '-b', head, 'main');
      git('commit', '-q', '--allow-empty', '-m', head);
    }
    await api()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name: 'pulls', visibility: 'public' })
      .expect(201);
    // The server runs in this process, so the push must not block the event loop.
    await promisify(execFile)(
      'git',
      [
        'push',
        '-q',
        `${origin.replace('://', `://${owner.username}:${owner.key}@`)}/${owner.username}/pulls.git`,
        'main',
        ...heads,
      ],
      { cwd: work, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    );
    pulls = [];
    for (const head of heads)
      pulls.push(
        (
          await api()
            .post(`/api/repositories/${owner.username}/pulls/pulls`)
            .set('cookie', owner.cookie)
            .send({ title: head, base: 'main', head })
            .expect(201)
        ).body.number,
      );
  }, 60_000);

  /** Four issues in a repository of their own, so no test finds another's pins. */
  beforeEach(async () => {
    const name = `pins${++repositories}`;
    await api()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name, visibility: 'public' })
      .expect(201);
    repo = `${owner.username}/${name}`;
    issues = [];
    for (const title of ['one', 'two', 'three', 'four'])
      issues.push(
        (
          await api()
            .post(at(''))
            .set('cookie', owner.cookie)
            .send({ title })
            .expect(201)
        ).body.number,
      );
  });

  afterAll(async () => {
    await app?.close();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('keeps pins in the order given, moves one, and unpins', async () => {
    const [one, two, three] = issues as [number, number, number];
    for (const number of [one, two, three]) await pin(number).expect(200);
    expect(await numbers()).toEqual([one, two, three]);

    await pin(three, { position: 0 }).expect(200);
    expect(await numbers()).toEqual([three, one, two]);
    await pin(three, { position: 1 }).expect(200);
    expect(await numbers()).toEqual([one, three, two]);
    await pin(two).expect(200);
    expect(await numbers()).toEqual([one, three, two]);

    await unpin(three).expect(200);
    await unpin(three).expect(200);
    expect(await numbers()).toEqual([one, two]);
    await pin(three, { position: 0 }).expect(200);
    expect(await numbers()).toEqual([three, one, two]);
  });

  it('says on the issue whether it is pinned, without counting as an update of it', async () => {
    const [one] = issues as [number];
    const get = async () =>
      (
        await api()
          .get(at(`/${one}`))
          .expect(200)
      ).body as {
        pinned: boolean;
        updatedAt: string;
      };
    const before = await get();
    expect(before.pinned).toBe(false);
    await pin(one).expect(200);
    expect(await get()).toMatchObject({
      pinned: true,
      updatedAt: before.updatedAt,
    });
  });

  it('refuses a fourth, also when several people pin at once', async () => {
    const statuses = (
      await Promise.all(issues.map((number) => pin(number)))
    ).map(({ status }) => status);
    expect(statuses.sort()).toEqual([200, 200, 200, 422]);
    const pins = await numbers();
    expect(pins).toHaveLength(3);
    const left = issues.find((number) => !pins.includes(number))!;
    expect((await pin(left)).body.message).toBe(
      'A repository can pin up to 3 issues; unpin one first',
    );
  });

  it('counts pull requests apart from issues, through the same route', async () => {
    repo = `${owner.username}/pulls`;
    const [first, second, third, fourth] = pulls as [
      number,
      number,
      number,
      number,
    ];
    const issue = (
      await api()
        .post(at(''))
        .set('cookie', owner.cookie)
        .send({ title: 'An issue' })
        .expect(201)
    ).body.number;
    for (const number of [first, second, third]) await pin(number).expect(200);
    expect((await pin(fourth).expect(422)).body.message).toContain(
      '3 pull requests',
    );
    await pin(issue).expect(200);

    await api()
      .post(at(`/${second}/close`))
      .set('cookie', owner.cookie);
    await db()
      .update(schema.pullRequest)
      .set({ state: 'merged' })
      .where(
        inArray(
          schema.pullRequest.issueId,
          db()
            .select({ id: schema.issue.id })
            .from(schema.issue)
            .where(eq(schema.issue.title, 'topic-3')),
        ),
      );
    expect(await pinned(true)).toMatchObject([
      { number: first, state: 'open' },
      { number: second },
      { number: third, state: 'merged' },
    ]);
    expect(await numbers()).toEqual([issue]);
  });

  it('lets only those who can write pin, and everyone who can read see', async () => {
    const [one] = issues as [number];
    await pin(one, {}, outsider).expect(403);
    await pin(one).expect(200);
    await unpin(one, outsider).expect(403);
    expect(await numbers()).toEqual([one]);
    await pin(9999).expect(404);
    await pin(one, { position: 3 }).expect(400);

    await api()
      .patch(`/api/repositories/${repo}`)
      .set('cookie', owner.cookie)
      .send({ visibility: 'private' })
      .expect(200);
    await api().get(at('/pinned')).set('cookie', outsider.cookie).expect(404);
  });

  it('drops the pin of a deleted issue, and keeps that of a closed one', async () => {
    const [one, two] = issues as [number, number];
    await pin(one).expect(200);
    await pin(two).expect(200);
    await api()
      .post(at(`/${two}/close`))
      .set('cookie', owner.cookie)
      .expect(201);
    await api()
      .delete(at(`/${one}`))
      .set('cookie', owner.cookie)
      .expect(200);
    expect(await pinned()).toMatchObject([{ number: two, state: 'closed' }]);
  });

  it('shows on the timeline and in the outbox, once for each change', async () => {
    const [one] = issues as [number];
    for (const call of [pin(one), pin(one), pin(one, { position: 0 })])
      await call.expect(200);
    await unpin(one).expect(200);

    const { timeline } = (
      await api()
        .get(at(`/${one}/timeline`))
        .expect(200)
    ).body;
    expect(
      timeline
        .map((item: { event?: { type: string } }) => item.event?.type)
        .filter((type?: string) => type?.endsWith('pinned')),
    ).toEqual(['pinned', 'unpinned']);
    const rest = await api()
      .get(`/api/v3/repos/${repo}/issues/${one}/events`)
      .expect(200);
    expect(rest.body.map((event: { event: string }) => event.event)).toEqual([
      'pinned',
      'unpinned',
    ]);

    const [row] = await db()
      .select({ repositoryId: schema.issue.repositoryId, id: schema.issue.id })
      .from(schema.issue)
      .innerJoin(
        schema.repository,
        eq(schema.repository.id, schema.issue.repositoryId),
      )
      .where(
        and(
          eq(schema.repository.slug, repo.split('/')[1]!),
          eq(schema.issue.number, one),
        ),
      );
    const events = await db()
      .select({
        type: schema.outboxEvent.type,
        payload: schema.outboxEvent.payload,
      })
      .from(schema.outboxEvent)
      .where(
        and(
          eq(schema.outboxEvent.repositoryId, row!.repositoryId),
          inArray(schema.outboxEvent.type, ['issue.pinned', 'issue.unpinned']),
        ),
      )
      .orderBy(schema.outboxEvent.createdAt);
    expect(events).toEqual([
      { type: 'issue.pinned', payload: { issueId: row!.id } },
      { type: 'issue.unpinned', payload: { issueId: row!.id } },
    ]);
  });

  describe('GraphQL, as gh issue pin uses it', () => {
    const mutate = (name: 'pinIssue' | 'unpinIssue', id: string, who = owner) =>
      graphql(
        `mutation($input: ${name[0]!.toUpperCase()}${name.slice(1)}Input!) { ${name}(input: $input) { issue { id } } }`,
        { input: { issueId: id } },
        who,
      );
    const read = async () =>
      (
        await graphql(
          `{ repository(owner: "${owner.username}", name: "${repo.split('/')[1]}") { pinnedIssues(first: 3) { totalCount nodes { id issue { number isPinned } } } issue(number: ${issues[0]}) { isPinned timelineItems(last: 5, itemTypes: [PINNED_EVENT, UNPINNED_EVENT]) { nodes { __typename ...on PinnedEvent { id actor { login } } } } } } }`,
        )
      ).data.repository;

    it('pins, reads and unpins an issue', async () => {
      const id = await nodeId(issues[0]!);
      expect(await mutate('pinIssue', id)).toEqual({
        data: { pinIssue: { issue: { id } } },
      });
      expect(await read()).toEqual({
        pinnedIssues: {
          totalCount: 1,
          nodes: [
            {
              id: expect.any(String),
              issue: { number: issues[0], isPinned: true },
            },
          ],
        },
        issue: {
          isPinned: true,
          timelineItems: {
            nodes: [
              {
                __typename: 'PinnedEvent',
                id: expect.stringMatching(/^[A-Z]+_/),
                actor: { login: owner.username },
              },
            ],
          },
        },
      });
      await mutate('unpinIssue', id);
      expect(await read()).toMatchObject({
        pinnedIssues: { totalCount: 0, nodes: [] },
        issue: { isPinned: false },
      });
    });

    it('resolves a pinned issue by its own id while it is pinned', async () => {
      const id = await nodeId(issues[0]!);
      await mutate('pinIssue', id);
      const pin = (await read()).pinnedIssues.nodes[0].id as string;
      const node = () =>
        graphql(
          'query($id: ID!) { node(id: $id) { __typename id ... on PinnedIssue { issue { number } } } }',
          { id: pin },
        );
      expect(await node()).toEqual({
        data: {
          node: {
            __typename: 'PinnedIssue',
            id: pin,
            issue: { number: issues[0] },
          },
        },
      });
      await mutate('unpinIssue', id);
      expect((await node()).errors[0].type).toBe('NOT_FOUND');
    });

    it('refuses someone who cannot write', async () => {
      const id = await nodeId(issues[0]!);
      const refused = await mutate('pinIssue', id, outsider);
      expect(refused.errors[0].type).toBe('FORBIDDEN');
      expect(await numbers()).toEqual([]);
    });

    it('takes a pull request’s id too, and leaves it out of pinnedIssues', async () => {
      repo = `${owner.username}/pulls`;
      const number = pulls[0]!;
      await unpin(number).expect(200);
      const id = await nodeId(number);
      const change = (name: 'pin' | 'unpin') =>
        graphql(
          `mutation($id: ID!) { ${name}Issue(input: { issueId: $id }) { issue { id isPinned state } } }`,
          { id },
        );
      expect(await change('pin')).toEqual({
        data: { pinIssue: { issue: null } },
      });
      expect(await numbers(true)).toContain(number);
      expect(await change('unpin')).toEqual({
        data: { unpinIssue: { issue: null } },
      });
      expect(await numbers(true)).not.toContain(number);
      await change('pin');
      const { pinnedIssues } = (
        await graphql(
          `{ repository(owner: "${owner.username}", name: "pulls") { pinnedIssues(first: 3) { nodes { issue { number } } } } }`,
        )
      ).data.repository;
      expect(
        pinnedIssues.nodes.map(
          (node: { issue: { number: number } }) => node.issue.number,
        ),
      ).not.toContain(number);
    });
  });
});
