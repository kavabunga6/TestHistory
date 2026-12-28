import { uiExamples, uiTerms } from "../i18n/interfaceTerms.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  createTestPlan,
  updateTestPlan,
  type TestPlanInput,
  type TestPlanReadModel
} from "../automationApi.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";

export function AutomationPlanForm({
  onCancel,
  onSaved,
  plan,
  projectId
}: {
  onCancel: () => void;
  onSaved: () => Promise<void>;
  plan?: TestPlanReadModel | undefined;
  projectId: string;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [selectorError, setSelectorError] = useState<string>();
  const { busy, error, submit } = useAutomationFormSubmit();

  useEffect(() => nameRef.current?.focus(), []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const thql = String(form.get("thql") ?? "").trim();
    const tags = parseList(String(form.get("tags") ?? ""));
    const testCaseIds = parseList(String(form.get("testCaseIds") ?? ""));
    const selector: TestPlanInput["selector"] = {
      ...(thql ? { thql } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(testCaseIds.length > 0 ? { testCaseIds } : {})
    };
    if (Object.keys(selector).length === 0) {
      setSelectorError(automationText.specifyThqlQueryTagsOr);
      return;
    }
    setSelectorError(undefined);
    const status = String(form.get("status")) as TestPlanReadModel["status"];
    const input: TestPlanInput = {
      name: String(form.get("name")).trim(),
      description: String(form.get("description") ?? "").trim(),
      launchNameTemplate: String(form.get("launchNameTemplate") ?? "").trim(),
      selector,
      status
    };
    await submit(async () => {
      if (plan === undefined) {
        await createTestPlan(projectId, input);
      } else {
        await updateTestPlan(projectId, plan.id, input);
      }
      await onSaved();
      onCancel();
    });
  };

  return (
    <form
      aria-busy={busy}
      className="automation-form automation-plan-form"
      onChange={() => setSelectorError(undefined)}
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="automation-plan-form-heading">
        <strong>
          {plan === undefined ? commonText.newTestPlan : automationText.editing(plan.name)}
        </strong>
        <span>{automationText.selectionMustIncludeThqlQuery}</span>
      </div>
      <label>
        {commonText.title}
        <input defaultValue={plan?.name ?? ""} maxLength={200} name="name" ref={nameRef} required />
      </label>
      <label>
        {commonText.status}
        <select className="th-select" defaultValue={plan?.status ?? "active"} name="status">
          <option value="active">{commonText.enabled}</option>
          <option value="disabled">{automationText.disabled}</option>
          {plan !== undefined ? <option value="archived">{commonText.archive}</option> : null}
        </select>
      </label>
      <label className="automation-form-wide">
        {uiTerms.queryLanguage}
        <input
          defaultValue={plan?.selector.thql ?? ""}
          maxLength={4000}
          name="thql"
          placeholder={uiExamples.tagQuery}
        />
      </label>
      <label>
        {automationText.commaSeparatedTags}
        <input defaultValue={plan?.selector.tags?.join(", ") ?? ""} name="tags" />
      </label>
      <label>
        {automationText.commaSeparatedTestCaseIds}
        <input defaultValue={plan?.selector.testCaseIds?.join(", ") ?? ""} name="testCaseIds" />
      </label>
      <label className="automation-form-wide">
        {commonText.description}
        <textarea
          defaultValue={plan?.description ?? ""}
          maxLength={4000}
          name="description"
          rows={2}
        />
      </label>
      <label className="automation-form-wide">
        {automationText.launchNameTemplate}
        <input
          defaultValue={plan?.launchNameTemplate ?? ""}
          maxLength={300}
          name="launchNameTemplate"
          placeholder={automationText.forExampleSmoke}
        />
      </label>
      {selectorError || error ? (
        <div className="automation-form-error" role="alert">
          {selectorError ?? error}
        </div>
      ) : null}
      <div className="automation-form-actions">
        <button disabled={busy} onClick={onCancel} type="button">
          {commonText.cancel}
        </button>
        <button className="reference-primary-action" disabled={busy} type="submit">
          {busy
            ? commonText.saving
            : plan === undefined
              ? automationText.createPlan
              : commonText.saveChanges}
        </button>
      </div>
    </form>
  );
}

function parseList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ];
}
