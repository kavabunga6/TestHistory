// Product names, protocol labels and sample input shared by both languages.
export const uiTerms = {
  product: "TestHistory",
  monogram: "TH",
  typeSample: "Aa",
  pixels: "px",
  sha256: "SHA-256",
  endToEnd: "E2E",
  queryLanguage: "THQL",
  testRail: "TestRail",
  utc: "UTC",
  id: "ID",
  allureId: "Allure ID",
  historyId: "History ID",
  redacted: "[redacted]",
  p95: "p95",
  oidc: "OIDC",
  scim: "SCIM 2.0",
  cloud: "Cloud",
  server: "Server"
} as const;

export const uiExamples = {
  owner: "qa-lead",
  issue: "PAY-337",
  caseKey: "QA-1289",
  testClass: "com.testhistory.CheckoutFlowTest",
  provider: "gitlab",
  tagQuery: 'tag = "smoke"',
  dashboardFields: "status, tag, owner, custom.Priority",
  identityProvider: "https://idp.example/tenant",
  testRailCloud: "https://team.testrail.io",
  testRailServer: "https://qa.example.org/testrail",
  issueUrl: "https://tracker.example/browse/{value}",
  issuePlaceholder: "{value}",
  failureQuery: 'status in ["failed", "broken"]'
} as const;
