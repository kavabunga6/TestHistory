import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import { AlertTriangle, CheckCircle2, Clock3, ShieldCheck } from "lucide-react";

import { getDeniedUiModel, type ApiState } from "./api.js";

export function ApiStateNotice({
  apiState,
  readyText,
  scope
}: {
  apiState: ApiState;
  readyText: string;
  scope: string;
}) {
  if (apiState.denied !== undefined) {
    const model = getDeniedUiModel(apiState.denied);

    return (
      <section
        className="surface-state denied"
        aria-label={workspaceText.sectionAccessDenied(scope)}
      >
        <ShieldCheck size={17} />
        <span>
          <strong>{model.title}</strong>
          <small>{model.message}</small>
        </span>
      </section>
    );
  }

  if (apiState.loading) {
    return (
      <section className="surface-state loading" aria-label={workspaceText.loadingSection(scope)}>
        <Clock3 size={17} />
        <span>
          <strong>
            {workspaceText.loading} {scope}
          </strong>
          <small>{workspaceText.waitingApiLocalDemoStill}</small>
        </span>
      </section>
    );
  }

  if (apiState.error !== undefined) {
    const offline = apiState.error.toLowerCase().includes("fetch");

    return (
      <section className="surface-state offline" aria-label={workspaceText.offline(scope)}>
        <AlertTriangle size={17} />
        <span>
          <strong>{offline ? commonText.apiUnavailable : commonText.apiError}</strong>
          <small>
            {offline
              ? workspaceText.showingCachedDataUntilApi(scope)
              : workspaceText.showingFallbackDataBecauseApi(scope)}
          </small>
        </span>
      </section>
    );
  }

  return (
    <section className="surface-state ready" aria-label={workspaceText.ready(scope)}>
      <CheckCircle2 size={17} />
      <span>
        <strong>{workspaceText.jobsAreReady}</strong>
        <small>{readyText}</small>
      </span>
    </section>
  );
}
