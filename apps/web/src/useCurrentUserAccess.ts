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
    const syncCurrentUser = (reset = true) => {
      const sequence = ++requestSequence.current;
      if (reset) setCurrentUser(undefined);
      const token = getStoredSessionToken();
      if (token === undefined) {
        return;
      }

      const isCurrent = () =>
        sequence === requestSequence.current && token === getStoredSessionToken();
      void loadCurrentUser(token)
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
      globalThis.removeEventListener("testhistory-auth-changed", sessionChanged);
      globalThis.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  return { currentUser, applyProfileUpdate };
}

export function useProjectDeleteAccess(currentUser?: CurrentUser, projectId?: string) {
  const [canDeleteEntities, setCanDeleteEntities] = useState(false);

  useEffect(() => {
    let active = true;
    if (currentUser === undefined || projectId === undefined) {
      setCanDeleteEntities(false);
      return;
    }
    if (currentUser.role === "admin") {
      setCanDeleteEntities(true);
      return;
    }

    void loadProjectSettingsFromApi(projectId)
      .then((settings) => {
        if (active) {
          const access = getProjectSettingsAccess(settings, currentUser.email);
          setCanDeleteEntities(access.role === "owner");
        }
      })
      .catch(() => {
        if (active) {
          setCanDeleteEntities(false);
        }
      });

    return () => {
      active = false;
    };
  }, [currentUser, projectId]);

  return canDeleteEntities;
}
