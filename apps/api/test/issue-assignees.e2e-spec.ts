import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hasBackends, signUp, startApp } from './harness.js';

type Account = Awaited<ReturnType<typeof signUp>> & { username: string };

/** Who may assign an issue, and to whom. */
describe.skipIf(!hasBackends)('issue assignees', () => {
  let app: INestApplication;
  let owner: Account;
  let helper: Account;
  let outsider: Account;
  let bystander: Account;
  let repo: string;
  const stamp = Date.now();
  const api = () => request(app.getHttpServer());

  const open = async (who: Account, assignees: Account[] = []) =>
    (
      await api()
        .post(`/api/repositories/${repo}/issues`)
        .set('cookie', who.cookie)
        .send({
          title: 'Assign me',
          assignees: assignees.map(({ username }) => username),
        })
        .expect(201)
    ).body as { number: number; assignees: string[] };
  const assign = (who: Account, number: number, assignees: Account[]) =>
    api()
      .put(`/api/repositories/${repo}/issues/${number}/assignees`)
      .set('cookie', who.cookie)
      .send({ usernames: assignees.map(({ username }) => username) });
  const assignable = (path: string) =>
    api()
      .get(`/api/v3/repos/${repo}/${path}`)
      .set('authorization', `token ${owner.key}`);

  beforeAll(async () => {
    ({ app } = await startApp());
    const account = async (name: string) => {
      const username = `${name}${stamp}`;
      return { ...(await signUp(app, username)), username };
    };
    owner = await account('asowner');
    helper = await account('ashelper');
    outsider = await account('asoutsider');
    bystander = await account('asbystander');
    await api()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name: 'tracker', visibility: 'public' })
      .expect(201);
    repo = `${owner.username}/tracker`;
    await api()
      .put(`/api/repositories/${repo}/collaborators/${helper.username}`)
      .set('cookie', owner.cookie)
      .send({ role: 'read' })
      .expect(200);
    const { body } = await api()
      .get('/api/invitations')
      .set('cookie', helper.cookie)
      .expect(200);
    await api()
      .post(`/api/invitations/${body.invitations[0].id}/accept`)
      .set('cookie', helper.cookie)
      .expect(204);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  it('drops the assignees of an author who cannot triage', async () => {
    const issue = await open(outsider, [bystander, owner]);
    expect(issue.assignees).toEqual([]);
    await assign(outsider, issue.number, [outsider]).expect(403);
  });

  it('refuses someone with no part in the repository or the issue', async () => {
    const { number } = await open(owner);
    const refused = await assign(owner, number, [helper, bystander]).expect(
      422,
    );
    expect(refused.body.message).toContain(bystander.username);
    await api()
      .post(`/api/repositories/${repo}/issues`)
      .set('cookie', owner.cookie)
      .send({ title: 'No', assignees: [bystander.username] })
      .expect(422);
    await assign(owner, number, [helper, owner]).expect(200);
  });

  it('takes the author and commenters of the issue', async () => {
    const { number } = await open(outsider);
    await assign(owner, number, [bystander]).expect(422);
    await api()
      .post(`/api/repositories/${repo}/issues/${number}/comments`)
      .set('cookie', bystander.cookie)
      .send({ body: 'I can take this' })
      .expect(201);
    await assign(owner, number, [outsider, bystander]).expect(200);
  });

  it('keeps an assignee who has since lost their role', async () => {
    const { number } = await open(owner, [helper]);
    await api()
      .delete(`/api/repositories/${repo}/collaborators/${helper.username}`)
      .set('cookie', owner.cookie)
      .expect(204);
    await assign(owner, number, [helper, owner]).expect(200);
    await assign(owner, number, [owner]).expect(200);
    await assign(owner, number, [helper, owner]).expect(422);
  });

  it('answers GitHub’s assignee checks the same way', async () => {
    const { number } = await open(outsider);
    await assignable(`assignees/${owner.username}`).expect(204);
    await assignable(`assignees/${outsider.username}`).expect(404);
    await assignable(`issues/${number}/assignees/${outsider.username}`).expect(
      204,
    );
    await assignable(`issues/${number}/assignees/${bystander.username}`).expect(
      404,
    );
    const { body } = await api()
      .post(`/api/v3/repos/${repo}/issues/${number}/assignees`)
      .set('authorization', `token ${owner.key}`)
      .send({ assignees: [bystander.username] })
      .expect(422);
    expect(body.errors).toEqual([
      { resource: 'Issue', field: 'assignees', code: 'invalid' },
    ]);
  });

  it('suggests those who can be assigned, to those who can assign', async () => {
    const { number } = await open(outsider);
    const suggest = (who: Account, query: object) =>
      api()
        .get(`/api/repositories/${repo}/suggestions/assignees`)
        .query(query)
        .set('cookie', who.cookie);
    const names = async (query: object) =>
      (await suggest(owner, query).expect(200)).body.users.map(
        (user: { username: string }) => user.username,
      );
    expect(await names({})).toEqual([owner.username]);
    expect(await names({ q: bystander.username })).toEqual([]);
    expect(await names({ q: outsider.username })).toEqual([]);
    expect(await names({ number })).toEqual(
      [outsider.username, owner.username].sort(),
    );
    await suggest(outsider, { number }).expect(403);
  });

  it('takes labels too only from someone who can triage', async () => {
    for (const name of ['bug', 'triaged'])
      await api()
        .post(`/api/repositories/${repo}/labels`)
        .set('cookie', owner.cookie)
        .send({ name, color: 'd73a4a' })
        .expect(201);
    const create = async (who: Account) =>
      (
        await api()
          .post(`/api/repositories/${repo}/issues`)
          .set('cookie', who.cookie)
          .send({ title: 'Labelled', labels: ['bug'] })
          .expect(201)
      ).body as { number: number; labels: { name: string }[] };
    expect((await create(owner)).labels).toHaveLength(1);
    const { number, labels } = await create(outsider);
    expect(labels).toEqual([]);
    await api()
      .put(`/api/repositories/${repo}/issues/${number}/labels`)
      .set('cookie', outsider.cookie)
      .send({ names: ['triaged'] })
      .expect(403);
  });
});
