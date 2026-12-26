import { useEffect, useRef, useState } from "react";

import {
  clearSessionToken,
  getStoredSessionToken,
  loadCurrentUser,
  sessionStorageKey,
  type CurrentUser
} from "./auth.js";
import { UserFacingRequestError } from "./userFacingErrors.js";
import { getProjectSettingsAccess, loadProjectSettingsFromApi } from "./projectSettings.js";

export function useCurrentUserAccess() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | undefined>();
  const requestSequence = useRef(0);

  function applyProfileUpdate(user: CurrentUser) {
    // A background reload started before this save may still return the old name.
    requestSequence.current++;
    setCurrentUser(user);
  }

  useEffect(() => {
    let request: AbortController | undefined;
    const syncCurrentUser = (reset = true) => {
      request?.abort();
      const sequence = ++requestSequence.current;
      if (reset) setCurrentUser(undefined);
      const token = getStoredSessionToken();
      if (token === undefined) {
        return;
      }

      const isCurrent = () =>
        sequence === requestSequence.current && token === getStoredSessionToken();
      request = new AbortController();
      void loadCurrentUser(token, request.signal)
        .then((user) => {
          if (isCurrent()) {
            globalThis.localStorage?.setItem("testhistory.actorId", user.email);
            globalThis.localStorage?.setItem("testhistory.userRole", user.role);
            setCurrentUser(user);
          }
        })
        .catch((error) => {
          if (isCurrent() && error instanceof UserFacingRequestError && error.status === 401) {
            clearSessionToken();
          }
        });
    };

    const sessionChanged = () => syncCurrentUser();
    const onStorage = (event: StorageEvent) => {
      if (event.key === sessionStorageKey || event.key === null) sessionChanged();
    };
    const revalidate = () => {
      if (document.visibilityState === "visible" && getStoredSessionToken()) syncCurrentUser(false);
    };
    syncCurrentUser();
    globalThis.addEventListener("testhistory-auth-changed", sessionChanged);
    globalThis.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      requestSequence.current++;
      request?.abort();
      globalThis.removeEventListener("testhistory-auth-changed", sessionChanged);
      globalThis.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  return { currentUser, applyProfileUpdate };
}

export function useProjectDeleteAccess(currentUser?: CurrentUser, projectId?: string) {
  const [owned, setOwned] = useState<{ user: CurrentUser; projectId: string }>();

  useEffect(() => {
    setOwned(undefined);
    if (currentUser?.status !== "active" || currentUser.role === "admin" || !projectId) return;

    const request = new AbortController();
    void loadProjectSettingsFromApi(projectId, request.signal)
      .then((settings) => {
        if (
          !request.signal.aborted &&
          settings.project.id === projectId &&
          getProjectSettingsAccess(settings, currentUser).role === "owner"
        ) {
          setOwned({ user: currentUser, projectId });
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setOwned(undefined);
      });

    return () => request.abort();
  }, [currentUser, projectId]);

  return (
    currentUser?.status === "active" &&
    !!projectId &&
    (currentUser.role === "admin" || (owned?.user === currentUser && owned.projectId === projectId))
  );
}
