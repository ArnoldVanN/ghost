import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hasBackends, signUp, startApp } from './harness.js';

type Account = Awaited<ReturnType<typeof signUp>> & { username: string };

/** What a private repository holds, and that it exists, stays with those who can read it, whatever its forks do. */
describe.skipIf(!hasBackends)('forks of private repositories', () => {
  let app: INestApplication;
  let owner: Account;
  let reader: Account;
  const stamp = Date.now();
  const api = () => request(app.getHttpServer());
  const at = (who: Account, slug: string) =>
    `/api/repositories/${who.username}/${slug}`;

  const create = (name: string, visibility: string) =>
    api()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name, visibility, readme: true })
      .expect(201);
  /** `reader` may read `slug` and nothing more. */
  const share = async (slug: string) => {
    await api()
      .put(`${at(owner, slug)}/collaborators/${reader.username}`)
      .set('cookie', owner.cookie)
      .send({ role: 'read' })
      .expect(200);
    const { body } = await api()
      .get('/api/invitations')
      .set('cookie', reader.cookie)
      .expect(200);
    await api()
      .post(`/api/invitations/${body.invitations[0].id}/accept`)
      .set('cookie', reader.cookie)
      .expect(204);
  };
  const fork = (slug: string, name: string, visibility: string) =>
    api()
      .post(`${at(owner, slug)}/fork`)
      .set('cookie', reader.cookie)
      .send({ name, visibility });
  const setVisibility = (who: Account, slug: string, visibility: string) =>
    api().patch(at(who, slug)).set('cookie', who.cookie).send({ visibility });
  const parentSeenBy = async (slug: string, who?: Account) => {
    const call = api().get(at(reader, slug));
    if (who) call.set('cookie', who.cookie);
    return (await call.expect(200)).body.parent;
  };

  beforeAll(async () => {
    ({ app } = await startApp());
    const account = async (username: string) => ({
      ...(await signUp(app, username)),
      username,
    });
    owner = await account(`forkowner${stamp}`);
    reader = await account(`forkreader${stamp}`);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  it('stay private when made, and when edited later', async () => {
    await create('secret', 'private');
    await share('secret');

    const refused = await fork('secret', 'leak', 'public').expect(422);
    expect(refused.body.message).toMatch(/private/);
    await fork('secret', 'copy', 'private').expect(201);

    await setVisibility(reader, 'copy', 'public').expect(422);
    await api()
      .patch(`/api/v3/repos/${reader.username}/copy`)
      .set('authorization', `token ${reader.key}`)
      .send({ private: false })
      .expect(422);
    await api().get(at(reader, 'copy')).expect(401);
    await api()
      .patch(at(reader, 'copy'))
      .set('cookie', reader.cookie)
      .send({ visibility: 'private', description: 'still mine' })
      .expect(200);

    await setVisibility(owner, 'secret', 'public').expect(200);
    await setVisibility(reader, 'copy', 'public').expect(200);
  });

  it('name their parent only to those who can read it', async () => {
    await create('upstream', 'public');
    await fork('upstream', 'downstream', 'public').expect(201);
    const parent = {
      username: owner.username,
      slug: 'upstream',
      name: 'upstream',
    };
    expect(await parentSeenBy('downstream')).toEqual(parent);

    await setVisibility(owner, 'upstream', 'private').expect(200);
    expect(await parentSeenBy('downstream')).toBeNull();
    expect(await parentSeenBy('downstream', reader)).toBeNull();
    expect(await parentSeenBy('downstream', owner)).toEqual(parent);

    // Already public, so saving the rest of the form must not trip over the parent.
    await api()
      .patch(at(reader, 'downstream'))
      .set('cookie', reader.cookie)
      .send({ visibility: 'public', description: 'edited' })
      .expect(200);
  });
});
