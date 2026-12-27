import { schema } from '@ghost/db';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/** GitHub's limit, for each of issues and pull requests. */
export const MAX_PINS = 3;

export class GetPinnedIssuesQueryDTO {
  @ApiPropertyOptional({
    description: 'Lists pinned pull requests rather than issues.',
  })
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  pullRequests?: boolean;
}

export class PinIssueRequestDTO {
  @ApiPropertyOptional({
    description:
      'Where among the pins to put it, first being 0. Left out, a new pin goes last and an existing one stays where it is.',
    minimum: 0,
    maximum: MAX_PINS - 1,
  })
  @IsInt()
  @Min(0)
  @Max(MAX_PINS - 1)
  @IsOptional()
  position?: number;
}

export class PinnedIssueDTO {
  @ApiProperty()
  @IsInt()
  number: number;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty({
    enumName: 'PullRequestState',
    enum: schema.pullRequestState.enumValues,
    description: 'Only a pull request can be `merged`.',
  })
  @IsIn(schema.pullRequestState.enumValues)
  state: (typeof schema.pullRequestState.enumValues)[number];

  @ApiProperty()
  @IsString()
  authorUsername: string;

  @ApiProperty({ type: String, nullable: true })
  @IsString()
  @IsOptional()
  authorName: string | null;

  @ApiProperty()
  @IsInt()
  commentCount: number;

  @ApiProperty()
  @IsISO8601()
  createdAt: string;
}

export class GetPinnedIssuesResponseDTO {
  @ApiProperty({ type: [PinnedIssueDTO], description: 'In pinned order.' })
  @ValidateNested({ each: true })
  @Type(() => PinnedIssueDTO)
  pinned: PinnedIssueDTO[];
}
