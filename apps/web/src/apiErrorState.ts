import { workspaceText } from "./i18n/workspaceText.js";
import type { ApiState } from "./api.js";
import { toUserErrorMessage } from "./userFacingErrors.js";

export function toApiErrorState(error: unknown): ApiState {
  return {
    loading: false,
    error: toUserErrorMessage(error, workspaceText.cannotCompleteActionLabel)
  };
}
