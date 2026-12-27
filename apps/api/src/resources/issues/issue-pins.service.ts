import { type Database, schema } from '@ghost/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';

import { DATABASE } from '../../database/database.module.js';
import type { Executor } from '../../lib/db/executor.js';
import { isoTimestamp } from '../../lib/db/sql.js';
import { publishEvent } from '../../lib/events/events.js';
import {
  IssueNotFoundError,
  PinLimitReachedError,
} from '../../lib/issues/issues.errors.js';
import { RepositoryAccessService } from '../../services/git/repository-access/repository-access.service.js';
import { MAX_PINS } from './dto/issue-pin.dto.js';

type RepositoryRef = { username: string; repo: string; requesterId?: string };
type PinRef = RepositoryRef & { number: number; requesterId: string };

/** The few issues, and apart from them the few pull requests, a repository keeps above its lists. */
@Injectable()
export class IssuePinsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly access: RepositoryAccessService,
  ) {}

  async list({
    pullRequests = false,
    ...target
  }: RepositoryRef & { pullRequests?: boolean }) {
    const repository = await this.access.authorize(target);
    const pinned = await this.db
      .select({
        number: schema.issue.number,
        title: schema.issue.title,
        state: sql<
          (typeof schema.pullRequestState.enumValues)[number]
        >`coalesce(${schema.pullRequest.state}::text, ${schema.issue.state}::text)`,
        authorUsername: sql<string>`coalesce(${schema.user.username}, '')`,
        authorName: schema.user.name,
        commentCount: schema.issue.commentCount,
        createdAt: isoTimestamp(schema.issue.createdAt),
      })
      .from(schema.issuePin)
      .innerJoin(schema.issue, eq(schema.issue.id, schema.issuePin.issueId))
      .innerJoin(schema.user, eq(schema.user.id, schema.issue.authorId))
      .leftJoin(
        schema.pullRequest,
        eq(schema.pullRequest.issueId, schema.issue.id),
      )
      .where(
        and(
          eq(schema.issue.repositoryId, repository.id),
          eq(schema.issue.isPullRequest, pullRequests),
        ),
      )
      .orderBy(asc(schema.issuePin.position));
    return { pinned };
  }

  /** Pins it, or moves it to `position` among the pins when it is one already. Pinning a pinned one again changes nothing. */
  pin({ position, ...ref }: PinRef & { position?: number }) {
    return this.change(ref, async (tx, issue, pins) => {
      const others = pins.filter((id) => id !== issue.id);
      const wasPinned = others.length < pins.length;
      if (wasPinned && position === undefined) return;
      if (others.length >= MAX_PINS)
        throw new PinLimitReachedError(MAX_PINS, issue.isPullRequest);
      const order = others.toSpliced(position ?? others.length, 0, issue.id);
      await tx
        .insert(schema.issuePin)
        .values(order.map((issueId, at) => ({ issueId, position: at })))
        .onConflictDoUpdate({
          target: schema.issuePin.issueId,
          set: { position: sql`excluded.position` },
        });
      if (!wasPinned) await this.record(tx, issue, ref.requesterId, 'pinned');
    });
  }

  unpin(ref: PinRef) {
    return this.change(ref, async (tx, issue, pins) => {
      if (!pins.includes(issue.id)) return;
      await tx
        .delete(schema.issuePin)
        .where(eq(schema.issuePin.issueId, issue.id));
      await this.record(tx, issue, ref.requesterId, 'unpinned');
    });
  }

  /** Runs `apply` with the ids pinned beside the issue, in order. Holds the repository's row, so two people pinning at once count each other's pin. */
  private async change(
    { username, repo, number, requesterId }: PinRef,
    apply: (
      tx: Executor,
      issue: { id: string; repositoryId: string; isPullRequest: boolean },
      pins: string[],
    ) => Promise<void>,
  ) {
    const repository = await this.access.authorize({
      username,
      repo,
      requesterId,
      operation: 'write',
    });
    await this.db.transaction(async (tx) => {
      await tx
        .select({ id: schema.repository.id })
        .from(schema.repository)
        .where(eq(schema.repository.id, repository.id))
        .for('no key update');
      const [issue] = await tx
        .select({
          id: schema.issue.id,
          repositoryId: schema.issue.repositoryId,
          isPullRequest: schema.issue.isPullRequest,
        })
        .from(schema.issue)
        .where(
          and(
            eq(schema.issue.repositoryId, repository.id),
            eq(schema.issue.number, number),
          ),
        );
      if (!issue) throw new IssueNotFoundError();
      const pins = await tx
        .select({ id: schema.issuePin.issueId })
        .from(schema.issuePin)
        .innerJoin(schema.issue, eq(schema.issue.id, schema.issuePin.issueId))
        .where(
          and(
            eq(schema.issue.repositoryId, repository.id),
            eq(schema.issue.isPullRequest, issue.isPullRequest),
          ),
        )
        .orderBy(asc(schema.issuePin.position));
      await apply(
        tx,
        issue,
        pins.map(({ id }) => id),
      );
    });
    return {};
  }

  private async record(
    tx: Executor,
    issue: { id: string; repositoryId: string },
    actorId: string,
    type: 'pinned' | 'unpinned',
  ) {
    await tx
      .insert(schema.issueEvent)
      .values({ issueId: issue.id, actorId, type });
    await publishEvent(tx, {
      type: `issue.${type}`,
      repositoryId: issue.repositoryId,
      actorId,
      payload: { issueId: issue.id },
    });
  }
}
