import { analyticsText } from "./i18n/analyticsText.js";
import { parseDurationMs } from "./resultDuration.js";
import { isResultQuarantined } from "./resultQuarantine.js";

import type { TestResult } from "./m1Workspace.js";
import { parseQuery } from "./analyticsQueryParser.js";
import type {
  FieldReference,
  OperatorValue,
  QueryExpression,
  QueryValidationResult,
  QueryValue
} from "./analyticsQueryTypes.js";
export type * from "./analyticsQueryTypes.js";

export function validateDashboardQuery(query: string): QueryValidationResult {
  try {
    const ast = parseQuery(query);
    return {
      ast,
      normalized: query.trim(),
      ok: true
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : analyticsText.couldntParseTheQuery,
      ok: false
    };
  }
}

export function filterResultsByQuery(results: TestResult[], query: string): TestResult[] {
  const ast = parseQuery(query);
  if (ast === undefined) {
    return results;
  }

  return results.filter((result) =>
    evaluateExpression(ast, (field) => getFieldValues(result, field))
  );
}

export function filterRecordsByQuery<T>(
  records: T[],
  query: string,
  toRecord: (record: T) => Record<string, QueryValue | QueryValue[] | undefined>
): T[] {
  const ast = parseQuery(query);
  if (ast === undefined) {
    return records;
  }

  return records.filter((record) => {
    const fields = toRecord(record);
    return evaluateExpression(ast, (field) => getRecordFieldValues(fields, field));
  });
}

function evaluateExpression(
  expression: QueryExpression,
  values: (field: FieldReference) => QueryValue[]
): boolean {
  if (expression.type === "and") {
    return (
      evaluateExpression(expression.left, values) && evaluateExpression(expression.right, values)
    );
  }
  if (expression.type === "or") {
    return (
      evaluateExpression(expression.left, values) || evaluateExpression(expression.right, values)
    );
  }
  if (expression.type === "not") {
    return !evaluateExpression(expression.expression, values);
  }
  if (expression.type !== "comparison") {
    return false;
  }

  const fieldValues = values(expression.field);
  const expected =
    typeof expression.value === "object" && expression.value !== null && "items" in expression.value
      ? expression.value.items
      : expression.value;

  return fieldValues.some((actual) => compareValue(actual, expression.operator, expected));
}

function compareValue(
  actual: QueryValue,
  operator: OperatorValue,
  expected: QueryValue | QueryValue[]
): boolean {
  if (Array.isArray(expected)) {
    return expected.some((item) => compareValue(actual, "=", item));
  }

  if (operator === "=") {
    return String(actual).toLowerCase() === String(expected).toLowerCase();
  }
  if (operator === "!=") {
    return String(actual).toLowerCase() !== String(expected).toLowerCase();
  }
  if (operator === "~=") {
    return String(actual).toLowerCase().includes(String(expected).toLowerCase());
  }

  const actualNumber = Number(actual);
  const expectedNumber = Number(expected);
  if (!Number.isFinite(actualNumber) || !Number.isFinite(expectedNumber)) {
    return false;
  }

  if (operator === ">") {
    return actualNumber > expectedNumber;
  }
  if (operator === ">=") {
    return actualNumber >= expectedNumber;
  }
  if (operator === "<") {
    return actualNumber < expectedNumber;
  }
  if (operator === "<=") {
    return actualNumber <= expectedNumber;
  }

  return false;
}

function getFieldValues(result: TestResult, field: FieldReference): QueryValue[] {
  const name = field.name.toLowerCase();
  if (name === "tag" || name === "tags") {
    return result.tags;
  }
  if (name === "cf" || name === "customfield" || name === "custom_field") {
    return getCustomFieldValues(result, field.key);
  }
  if (name === "parameter" || name === "param" || name === "ev") {
    return getParameterValues(result, field.key);
  }
  if (name === "status") {
    return [result.status];
  }
  if (name === "muted") {
    return [isResultQuarantined(result)];
  }
  if (name === "durationms") {
    return [parseDurationMs(result.duration)];
  }
  if (name === "issue" || name === "defect") {
    return [result.defect, ...result.issues].filter(
      (value): value is string => value !== undefined
    );
  }
  if (name === "link") {
    return result.links;
  }
  if (name === "testkey") {
    return result.testKeys;
  }
  if (name === "member") {
    return result.members;
  }

  const directValues: Record<string, QueryValue | QueryValue[]> = {
    allureid: result.allureId,
    casetype: result.caseType,
    layer: result.layer,
    name: result.name,
    owner: result.owner,
    severity: result.severity,
    suite: result.suite,
    workflow: result.workflow
  };
  const value = directValues[name];
  if (Array.isArray(value)) {
    return value;
  }
  return value === undefined ? [] : [value];
}

function getRecordFieldValues(
  record: Record<string, QueryValue | QueryValue[] | undefined>,
  field: FieldReference
): QueryValue[] {
  const directValue = record[field.name.toLowerCase()] ?? record[field.name];
  if (Array.isArray(directValue)) {
    return directValue;
  }
  return directValue === undefined ? [] : [directValue];
}

function getCustomFieldValues(result: TestResult, key: string | undefined): string[] {
  if (key === undefined) {
    return result.customFields.map((field) => field.value);
  }
  return result.customFields
    .filter((field) => field.label.toLowerCase() === key.toLowerCase())
    .map((field) => field.value);
}

function getParameterValues(result: TestResult, key: string | undefined): string[] {
  const parameters = result.parameters ?? [];
  if (key === undefined) {
    return parameters.map((parameter) => parameter.value);
  }
  return parameters
    .filter((parameter) => parameter.name.toLowerCase() === key.toLowerCase())
    .map((parameter) => parameter.value);
}
