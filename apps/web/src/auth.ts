import {
  UserFacingRequestError,
  fetchForUi,
  readJsonForUi,
  requireOkForUi
} from "./userFacingErrors.js";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
  status: "active" | "disabled";
};

export type PersonalApiToken = {
  id: string;
  name: string;
  prefix: string;
  fingerprint: string;
  status: "active" | "revoked";
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
};

export function personalTokenStatus(
  token: Pick<PersonalApiToken, "status" | "expiresAt">,
  now = Date.now()
) {
  if (token.status === "revoked") return "revoked";
  return token.expiresAt !== undefined && Date.parse(token.expiresAt) <= now ? "expired" : "active";
}

type AuthSessionResponse = {
  session: { token: string; expiresAt: string; id: string };
  user: CurrentUser;
};

type CurrentUserResponse = {
  auth: { method: "session" | "personal-token" };
  user: CurrentUser;
};

export const sessionStorageKey = "testhistory.sessionToken";

export function getStoredSessionToken(): string | undefined {
  try {
    return globalThis.localStorage?.getItem(sessionStorageKey) ?? undefined;
  } catch {
    return undefined;
  }
}

export function storeSessionToken(token: string): void {
  globalThis.localStorage?.setItem(sessionStorageKey, token);
}

export function clearSessionToken(): void {
  globalThis.localStorage?.removeItem(sessionStorageKey);
  globalThis.localStorage?.removeItem("testhistory.actorId");
  globalThis.localStorage?.removeItem("testhistory.userRole");
  globalThis.dispatchEvent?.(new CustomEvent("testhistory-auth-changed"));
}

export async function registerUser(input: {
  email: string;
  name: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return authJson<AuthSessionResponse>("register", { method: "POST", data: input });
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return authJson<AuthSessionResponse>("login", { method: "POST", data: input });
}

export async function loadCurrentUser(
  token = getStoredSessionToken(),
  signal?: AbortSignal
): Promise<CurrentUser> {
  const payload = await accountRequest<CurrentUserResponse>("me", { token, signal });
  return payload.user;
}

export async function loadPersonalTokens(
  token = getStoredSessionToken(),
  signal?: AbortSignal
): Promise<PersonalApiToken[]> {
  if (token === undefined) return [];
  const payload = await accountRequest<{ items: PersonalApiToken[] }>("tokens", { token, signal });
  return payload.items;
}

export function createPersonalToken(input: { name: string; scopes: string[]; expiresAt?: string }) {
  return accountRequest<{ secret: string; token: PersonalApiToken }>("tokens", {
    method: "POST",
    data: input
  });
}

export async function revokePersonalToken(tokenId: string): Promise<PersonalApiToken> {
  const payload = await accountRequest<{ token: PersonalApiToken }>(
    `tokens/${encodeURIComponent(tokenId)}`,
    { method: "DELETE" }
  );
  return payload.token;
}

export type AccountSession = {
  id: string;
  current: boolean;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt: string;
};

export async function updateProfileName(name: string) {
  return (await accountRequest<{ user: CurrentUser }>("me", { method: "PATCH", data: { name } }))
    .user;
}

export function changePassword(currentPassword: string, newPassword: string, userId?: string) {
  const path =
    userId === undefined ? "password" : "users/" + encodeURIComponent(userId) + "/password";
  return accountRequest(path, { method: "POST", data: { currentPassword, newPassword } });
}

export async function loadAccountUsers() {
  return (await accountRequest<{ items: CurrentUser[] }>("users")).items;
}

export async function loadSessions() {
  return (await accountRequest<{ items: AccountSession[] }>("sessions")).items;
}

export function endSessions(id?: string) {
  return accountRequest(id === undefined ? "sessions" : "sessions/" + encodeURIComponent(id), {
    method: "DELETE"
  });
}

type AuthOptions = {
  signal?: AbortSignal | undefined;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  data?: object;
  token?: string | undefined;
};

async function accountRequest<T>(path: string, options: AuthOptions = {}) {
  const token = options.token ?? getStoredSessionToken();
  if (!token) throw new UserFacingRequestError("http", 401);
  return authJson<T>(path, { ...options, token });
}

async function authJson<T>(
  path: string,
  { method = "GET", data, token, signal }: AuthOptions
): Promise<T> {
  const session = getStoredSessionToken();
  const timeout = AbortSignal.timeout(20000);
  const response = await fetchForUi("/api/v1/auth/" + path, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(data && { "content-type": "application/json" })
    },
    ...(data && { body: JSON.stringify(data) }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  requireOkForUi(response);
  const result = await readJsonForUi<T>(response);
  // A different tab may have switched accounts while the response body was streaming.
  if (session !== getStoredSessionToken()) throw new UserFacingRequestError("http", 401);
  return result;
}
