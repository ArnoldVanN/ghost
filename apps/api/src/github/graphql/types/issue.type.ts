import { createUnionType, Field, ID, ObjectType } from '@nestjs/graphql';

import { Connection } from '../connection.js';
import { IssueState, IssueStateReason } from '../enums.js';
import { IssueOrPullRequestFields } from './issue-or-pull-request.type.js';
import {
  Assignable,
  Labelable,
  Node,
  UniformResourceLocatable,
} from './node.interface.js';
import { PullRequestNode } from './pull-request.type.js';

@ObjectType('Issue', {
  implements: () => [Node, UniformResourceLocatable, Labelable, Assignable],
})
export class IssueNode extends IssueOrPullRequestFields {
  kind = 'Issue' as const;

  @Field(() => IssueState)
  state: IssueState;

  @Field(() => IssueStateReason, { nullable: true })
  stateReason: IssueStateReason | null;

  @Field()
  isPinned: boolean;
}

export const IssueConnection = Connection(IssueNode, 'Issue');

@ObjectType('PinnedIssue', { implements: () => [Node] })
export class PinnedIssueNode {
  kind = 'PinnedIssue' as const;

  @Field(() => ID)
  id: string;

  @Field(() => IssueNode)
  issue: IssueNode;
}

export const PinnedIssueConnection = Connection(PinnedIssueNode, 'PinnedIssue');

export const IssueOrPullRequest = createUnionType({
  name: 'IssueOrPullRequest',
  types: () => [IssueNode, PullRequestNode] as const,
  resolveType: (value: { kind: string }) => value.kind,
});
