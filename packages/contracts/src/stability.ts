/** Limits shared by the report, launch comparisons and their explanations in the UI. */
export const stabilityPolicy = {
  launchLimit: 20,
  failureTransitions: 2,
  baselineSamples: 3,
  durationRatio: 1.5,
  durationDeltaMs: 100
} as const;

export type StabilitySignal = {
  caseId: string;
  name: string;
  owners: string[];
  branch?: string;
  launchId: string;
  resultId: string;
  observations: number;
  failures: number;
  transitions: number;
  retries: number;
  recoveries: number;
  markedFlaky: boolean;
  flaky: boolean;
  slow: boolean;
  latestMs?: number;
  medianMs?: number;
  samples: number;
};
export type StabilityPage = {
  launches: number;
  variants: number;
  flaky: number;
  slow: number;
  recovered: number;
  total: number;
  offset: number;
  limit: number;
  items: StabilitySignal[];
};
