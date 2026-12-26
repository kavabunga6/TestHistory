import { settingsText } from "../i18n/settingsText.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "../Account.js";
import {
  getProjectSettingsAccess,
  loadProjectSettingsFromApi,
  saveProjectAccessSettings,
  saveProjectArtifactSettings,
  type ProjectAccessChange,
  type ProjectApiToken,
  type ProjectArtifactRetention,
  type ProjectSettings
} from "../projectSettings.js";
import { updateToken } from "../useTokenActions.js";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import type { ApiStatus } from "./ProjectSettingsReferenceModel.js";

const savedMessages: Record<ProjectAccessChange["section"], string> = {
  memberships: settingsText.memberSettingsSaved,
  visibility: settingsText.visibilitySettingsSaved,
  integrationProviders: settingsText.integrationsSaved,
  customFieldMappings: settingsText.fieldMappingsSaved
};

export function useProjectSettings(projectId: string | undefined, initial?: ProjectSettings) {
  const [settings, setSettings] = useState(projectId === undefined ? initial : undefined);
  const user = useAccount()?.user;
  const access = useMemo(
    () => settings && getProjectSettingsAccess(settings, user),
    [settings, user]
  );
  const [apiStatus, setApiStatus] = useState<ApiStatus>("loading");
  const [apiMessage, setApiMessage] = useState(settingsText.loadingAccessSettings);
  const [denied, setDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);

  function fail(message: string) {
    setApiStatus("error");
    setApiMessage(message);
  }

  useEffect(() => {
    const controller = new AbortController();
    setApiStatus("loading");
    setDenied(false);
    void loadProjectSettingsFromApi(projectId, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        if (projectId !== undefined && loaded.project.id !== projectId) {
          setSettings(undefined);
          fail(settingsText.serverReturnedSettingsDifferentProject);
          return;
        }
        setSettings(loaded);
        setApiStatus("ready");
        setApiMessage(settingsText.settingsLoadedFromApi);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSettings(undefined);
        setDenied(error instanceof UserFacingRequestError && error.status === 403);
        fail(
          error instanceof Error && error.message.startsWith(settingsText.noProjectsAvailable)
            ? settingsText.noProjectsAvailableCreateProject
            : toUserErrorMessage(error, settingsText.couldntLoadProjectSettingsRefresh)
        );
      });
    return () => controller.abort();
  }, [projectId, attempt]);

  function reload() {
    if (lock.current) return;
    setSettings(undefined);
    setAttempt((value) => value + 1);
  }

  function setBusy(busy: boolean) {
    lock.current = busy;
    setSaving(busy);
  }

  async function save(change: ProjectAccessChange | ProjectArtifactRetention) {
    if (lock.current || apiStatus !== "ready" || !settings || !access?.canWriteSettings) return;
    setBusy(true);
    try {
      if ("section" in change) {
        const saved = await saveProjectAccessSettings(settings, change);
        setSettings(saved);
        setApiMessage(savedMessages[change.section]);
      } else {
        const saved = await saveProjectArtifactSettings(settings.project.id, change);
        setSettings({
          ...settings,
          artifactRetention: saved,
          retentionPolicies: saved.retentionPolicies
        });
        setApiMessage(settingsText.retentionSettingsSaved);
      }
    } catch (error) {
      if (error instanceof UserFacingRequestError && error.status === 409) {
        fail(settingsText.sectionChangedLoadLatestSettings);
      } else {
        fail(toUserErrorMessage(error, settingsText.couldntSaveProjectSettingsTry));
      }
    } finally {
      setBusy(false);
    }
  }

  function tokenChanged(token: ProjectApiToken) {
    setSettings(
      (current) => current && { ...current, apiTokens: updateToken(current.apiTokens, token) }
    );
    setApiMessage(
      token.status === "revoked" ? settingsText.tokenRevokedViaApi : settingsText.tokenCreatedViaApi
    );
  }

  return {
    settings,
    access,
    apiStatus,
    apiMessage,
    denied,
    saving,
    setBusy,
    fail,
    reload,
    save,
    tokenChanged
  };
}
