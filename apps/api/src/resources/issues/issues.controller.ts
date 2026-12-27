import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Session,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { UserSession } from '@thallesp/nestjs-better-auth';

import { SignInOptional } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { TransformToLowercasePipe } from '../../pipes/transform-to-lowercase/transform-to-lowercase.pipe.js';
import {
  CreateIssueRequestDTO,
  UpdateIssueRequestDTO,
} from './dto/create-issue.dto.js';
import {
  GetIssuesQueryDTO,
  GetIssuesResponseDTO,
  GetIssueTimelineResponseDTO,
  IssueDetailDTO,
  IssueDTO,
} from './dto/issue.dto.js';
import {
  CreateIssueCommentRequestDTO,
  GetIssueCommentsResponseDTO,
  IssueCommentDTO,
  UpdateIssueCommentRequestDTO,
} from './dto/issue-comment.dto.js';
import {
  SetIssueAssigneesRequestDTO,
  SetIssueLabelsRequestDTO,
} from './dto/label.dto.js';
import {
  GetPinnedIssuesQueryDTO,
  GetPinnedIssuesResponseDTO,
  MAX_PINS,
  PinIssueRequestDTO,
} from './dto/issue-pin.dto.js';
import { IssuePinsService } from './issue-pins.service.js';
import { IssuesService } from './issues.service.js';

@Controller('repositories/:username/:repo/issues')
@ApiTags('Issues')
export class IssuesController {
  constructor(
    private readonly issues: IssuesService,
    private readonly pins: IssuePinsService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Open an issue' })
  @ApiCreatedResponse({ type: IssueDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  createIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Body() body: CreateIssueRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.createIssue({
      username,
      repo,
      requesterId: session.user.id,
      body,
    });
  }

  @Get()
  @SignInOptional()
  @ApiOperation({ summary: 'List issues' })
  @ApiOkResponse({ type: GetIssuesResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getIssues(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Query() query: GetIssuesQueryDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.getIssues({
      username,
      repo,
      requesterId: session?.user?.id,
      query,
    });
  }

  // Ahead of `:number`, which would refuse the word.
  @Get('pinned')
  @SignInOptional()
  @ApiOperation({
    summary: 'List pinned issues, or pinned pull requests',
    description: `Up to ${MAX_PINS} of each, in pinned order.`,
  })
  @ApiOkResponse({ type: GetPinnedIssuesResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getPinned(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Query() { pullRequests }: GetPinnedIssuesQueryDTO,
    @Session() session: UserSession,
  ) {
    return this.pins.list({
      username,
      repo,
      requesterId: session?.user?.id,
      pullRequests,
    });
  }

  @Put(':number/pin')
  @ApiOperation({
    summary: 'Pin an issue or pull request, or move a pinned one',
    description: `Needs write access. A repository pins up to ${MAX_PINS} issues and ${MAX_PINS} pull requests.`,
  })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDTO })
  pin(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Body() { position }: PinIssueRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.pins.pin({
      username,
      repo,
      number,
      requesterId: session.user.id,
      position,
    });
  }

  @Delete(':number/pin')
  @ApiOperation({ summary: 'Unpin an issue or pull request' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  unpin(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.pins.unpin({
      username,
      repo,
      number,
      requesterId: session.user.id,
    });
  }

  @Get(':number')
  @SignInOptional()
  @ApiOperation({ summary: 'Get an issue' })
  @ApiOkResponse({ type: IssueDetailDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.getIssue({
      username,
      repo,
      number,
      requesterId: session?.user?.id,
    });
  }

  @Patch(':number')
  @ApiOperation({ summary: 'Edit an issue title or description' })
  @ApiOkResponse({ type: IssueDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  updateIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Body() body: UpdateIssueRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.updateIssue({
      username,
      repo,
      number,
      requesterId: session.user.id,
      body,
    });
  }

  @Delete(':number')
  @ApiOperation({ summary: 'Delete an issue' })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiOkResponse({ schema: { type: 'object' } })
  deleteIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.deleteIssue({
      username,
      repo,
      number,
      requesterId: session.user.id,
    });
  }

  @Post(':number/close')
  @ApiOperation({ summary: 'Close an issue' })
  @ApiOkResponse({ type: IssueDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiConflictResponse({ type: ErrorResponseDTO })
  closeIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.closeIssue({
      username,
      repo,
      number,
      requesterId: session.user.id,
    });
  }

  @Post(':number/reopen')
  @ApiOperation({ summary: 'Reopen a closed issue' })
  @ApiOkResponse({ type: IssueDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiConflictResponse({ type: ErrorResponseDTO })
  reopenIssue(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.reopenIssue({
      username,
      repo,
      number,
      requesterId: session.user.id,
    });
  }

  @Get(':number/comments')
  @SignInOptional()
  @ApiOperation({ summary: 'Comments on an issue' })
  @ApiOkResponse({ type: GetIssueCommentsResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getComments(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.getComments({
      username,
      repo,
      number,
      requesterId: session?.user?.id,
    });
  }

  @Post(':number/comments')
  @ApiOperation({ summary: 'Comment on an issue' })
  @ApiCreatedResponse({ type: IssueCommentDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  createComment(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Body() body: CreateIssueCommentRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.createComment({
      username,
      repo,
      number,
      requesterId: session.user.id,
      body: body.body,
    });
  }

  @Patch(':number/comments/:commentId')
  @ApiOperation({ summary: 'Edit an issue comment' })
  @ApiOkResponse({ type: IssueCommentDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  updateComment(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Param('commentId') commentId: string,
    @Body() body: UpdateIssueCommentRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.updateComment({
      username,
      repo,
      number,
      requesterId: session.user.id,
      commentId,
      body: body.body,
    });
  }

  @Delete(':number/comments/:commentId')
  @ApiOperation({ summary: 'Delete an issue comment' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  deleteComment(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Param('commentId') commentId: string,
    @Session() session: UserSession,
  ) {
    return this.issues.deleteComment({
      username,
      repo,
      number,
      requesterId: session.user.id,
      commentId,
    });
  }

  @Get(':number/timeline')
  @SignInOptional()
  @ApiOperation({ summary: 'Comments and events interleaved oldest-first' })
  @ApiOkResponse({ type: GetIssueTimelineResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  getTimeline(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Session() session: UserSession,
  ) {
    return this.issues.getTimeline({
      username,
      repo,
      number,
      requesterId: session?.user?.id,
    });
  }

  @Put(':number/labels')
  @ApiOperation({ summary: 'Replace the labels on an issue' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  setIssueLabels(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Body() body: SetIssueLabelsRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.setIssueLabels({
      username,
      repo,
      number,
      requesterId: session.user.id,
      names: body.names,
    });
  }

  @Put(':number/assignees')
  @ApiOperation({ summary: 'Replace the assignees on an issue' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  setIssueAssignees(
    @Param('username', TransformToLowercasePipe) username: string,
    @Param('repo', TransformToLowercasePipe) repo: string,
    @Param('number', ParseIntPipe) number: number,
    @Body() body: SetIssueAssigneesRequestDTO,
    @Session() session: UserSession,
  ) {
    return this.issues.setIssueAssignees({
      username,
      repo,
      number,
      requesterId: session.user.id,
      usernames: body.usernames,
    });
  }
}
