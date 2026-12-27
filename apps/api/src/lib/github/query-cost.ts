import {
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  Kind,
  type SelectionSetNode,
  visit,
} from 'graphql';

/** Fields a document may spell out, and may come to once its fragments are filled in. The longest query gh sends stays in the hundreds. */
const MAX_FIELDS = 2_000;
const MAX_DEPTH = 25;
/** GitHub's own limit on the nodes a query's `first` and `last` multiply out to. */
const MAX_NODES = 500_000;

type Cost = { fields: number; depth: number; nodes: number };

/** Whether the document is short enough to validate, whose work grows with the square of its fields. */
export function tooManyFields(document: DocumentNode): string | null {
  let fields = 0;
  visit(document, { Field: () => void fields++ });
  return fields > MAX_FIELDS
    ? `Query has ${fields} fields, which exceeds the maximum limit of ${MAX_FIELDS}.`
    : null;
}

/** Why one operation of a valid document asks for too much, or null. One request counts once against the rate limit, whatever it asks for. */
export function tooCostly(
  document: DocumentNode,
  operation: SelectionSetNode,
  variables: Record<string, unknown>,
): string | null {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions)
    if (definition.kind === Kind.FRAGMENT_DEFINITION)
      fragments.set(definition.name.value, definition);
  // Each fragment is costed once, however often it is spread: fragments spreading fragments twice would otherwise take exponential time.
  const costs = new Map<string, Cost>();

  const pageSize = (field: FieldNode) => {
    const sizes = (field.arguments ?? [])
      .filter(({ name }) => name.value === 'first' || name.value === 'last')
      .map(({ value }) =>
        value.kind === Kind.INT
          ? Number(value.value)
          : value.kind === Kind.VARIABLE
            ? Number(variables[value.name.value] ?? 0)
            : 0,
      );
    return Math.max(0, ...sizes);
  };
  const costOf = (set: SelectionSetNode): Cost => {
    const total: Cost = { fields: 0, depth: 0, nodes: 0 };
    for (const selection of set.selections) {
      let cost: Cost;
      if (selection.kind === Kind.FIELD) {
        const below = selection.selectionSet
          ? costOf(selection.selectionSet)
          : { fields: 0, depth: 0, nodes: 0 };
        const size = pageSize(selection);
        cost = {
          fields: below.fields + 1,
          depth: below.depth + 1,
          nodes: size > 0 ? size * (1 + below.nodes) : below.nodes,
        };
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        cost = costOf(selection.selectionSet);
      } else {
        const name = selection.name.value;
        cost = costs.get(name) ?? costOf(fragments.get(name)!.selectionSet);
        costs.set(name, cost);
      }
      total.fields += cost.fields;
      total.depth = Math.max(total.depth, cost.depth);
      total.nodes += cost.nodes;
    }
    return total;
  };

  const { fields, depth, nodes } = costOf(operation);
  if (fields > MAX_FIELDS)
    return `Query has ${fields} fields, which exceeds the maximum limit of ${MAX_FIELDS}.`;
  if (depth > MAX_DEPTH)
    return `Query has depth of ${depth}, which exceeds max depth of ${MAX_DEPTH}.`;
  if (nodes > MAX_NODES)
    return `This query requests up to ${nodes.toLocaleString('en-US')} possible nodes which exceeds the maximum limit of ${MAX_NODES.toLocaleString('en-US')}.`;
  return null;
}
