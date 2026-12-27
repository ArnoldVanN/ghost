import type { ApolloServerPlugin } from '@apollo/server';
import { tooCostly, tooManyFields } from './query-cost.js';
import {
  GraphQLError,
  OverlappingFieldsCanBeMergedRule,
  specifiedRules,
  validate,
  valueFromASTUntyped,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';

const TYPE_CONFLICT = /return conflicting types/;
const OTHER_CONFLICT =
  /are different fields|differing arguments|differing stream directives/;

/** GitHub accepts one response name with different types in fragments that cannot both apply (gh selects `state` on both Issue and PullRequest); graphql-js refuses it. Every other overlap stays refused. */
const OverlappingFieldsAsOnGitHubRule: ValidationRule = (context) =>
  OverlappingFieldsCanBeMergedRule(
    Object.create(context, {
      reportError: {
        value: (error: GraphQLError) => {
          if (
            TYPE_CONFLICT.test(error.message) &&
            !OTHER_CONFLICT.test(error.message)
          )
            return;
          context.reportError(error);
        },
      },
    }) as ValidationContext,
  );

export const githubValidationRules = specifiedRules.map((rule) =>
  rule === OverlappingFieldsCanBeMergedRule
    ? OverlappingFieldsAsOnGitHubRule
    : rule,
);

const refuse = (message: string, nodes?: GraphQLError['nodes']) => {
  throw new GraphQLError(message, {
    nodes,
    extensions: {
      code: 'GRAPHQL_VALIDATION_FAILED',
      http: { status: 400 },
    },
  });
};

/** Validates with githubValidationRules in Apollo's place, and refuses what would cost too much to answer; Apollo's own validation must be off (`dangerouslyDisableValidation`). Answers the first error with 400, as Apollo's validation does. */
export const githubValidationPlugin: ApolloServerPlugin = {
  async requestDidStart() {
    return {
      async didResolveOperation({ schema, document, operation, request }) {
        const tooLong = tooManyFields(document);
        if (tooLong) refuse(tooLong);
        const [error] = validate(schema, document, githubValidationRules);
        if (error) refuse(error.message, error.nodes);
        // After validating, which refuses fragments that spread themselves.
        const costly = tooCostly(document, operation!.selectionSet, {
          ...Object.fromEntries(
            (operation!.variableDefinitions ?? []).flatMap(
              ({ variable, defaultValue }) =>
                defaultValue
                  ? [[variable.name.value, valueFromASTUntyped(defaultValue)]]
                  : [],
            ),
          ),
          ...request.variables,
        });
        if (costly) refuse(costly);
      },
    };
  },
};
