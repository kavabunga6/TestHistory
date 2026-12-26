export type QueryValidationResult =
  | {
      ast: QueryExpression | undefined;
      normalized: string;
      ok: true;
    }
  | {
      error: string;
      ok: false;
    };

export type Token =
  | { type: "identifier"; value: string }
  | { type: "string"; value: string }
  | { type: "number"; value: number }
  | { type: "operator"; value: "=" | "!=" | "~=" | ">" | ">=" | "<" | "<=" }
  | { type: "keyword"; value: "and" | "or" | "in" | "not" | "true" | "false" }
  | { type: "symbol"; value: "(" | ")" | "[" | "]" | "," };

export type OperatorValue = Extract<Token, { type: "operator" }>["value"] | "in";
export type SymbolValue = Extract<Token, { type: "symbol" }>["value"];
export type KeywordValue = Extract<Token, { type: "keyword" }>["value"];

export type FieldReference = {
  key?: string;
  name: string;
};

export type QueryExpression =
  | {
      field: FieldReference;
      operator: OperatorValue;
      value: QueryList | QueryValue;
      type: "comparison";
    }
  | QueryList
  | { left: QueryExpression; right: QueryExpression; type: "and" | "or" }
  | { expression: QueryExpression; type: "not" };

export type QueryList = { items: QueryValue[]; type: "list" };
export type QueryValue = boolean | number | string;
