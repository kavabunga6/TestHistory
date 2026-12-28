import { uiTerms } from "../i18n/interfaceTerms.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useState } from "react";
import { ListFilter, Pencil, Plus } from "lucide-react";
import { AutomationPlanForm } from "./AutomationPlanForm.js";
import { EmptyAutomation, StatusChip, type AutomationPanelProps } from "./AutomationPanel.js";

export function PlansPanel({ data, creating, setCreating, onChanged }: AutomationPanelProps) {
  const [editingPlanId, setEditingPlanId] = useState<string>();
  const editingPlan = data.plans.find((plan) => plan.id === editingPlanId);
  return (
    <div className="automation-content">
      <div className="automation-toolbar">
        <div>
          <strong>{commonText.testPlans}</strong>
          <span>{automationText.savedSelectionsAutomatedTestCases}</span>
        </div>
        {data.plans.length > 0 ? (
          <button
            className="reference-primary-action"
            type="button"
            onClick={() => {
              setEditingPlanId(undefined);
              setCreating(!creating);
            }}
          >
            <Plus size={16} /> {automationText.createPlan}
          </button>
        ) : null}
      </div>
      {creating || editingPlan !== undefined ? (
        <AutomationPlanForm
          key={editingPlan?.id ?? "new"}
          projectId={data.projectId}
          plan={editingPlan}
          onCancel={() => {
            setCreating(false);
            setEditingPlanId(undefined);
          }}
          onSaved={onChanged}
        />
      ) : null}
      <div className="automation-grid">
        {data.plans.map((plan) => (
          <article
            className={`automation-card automation-plan-card${editingPlanId === plan.id ? " is-editing" : ""}`}
            key={plan.id}
          >
            <div className="automation-card-heading">
              <strong>{plan.name}</strong>
              <div className="automation-plan-card-actions">
                <StatusChip status={plan.status} />
                <button
                  aria-label={automationText.editPlan(plan.name)}
                  className="automation-plan-edit"
                  onClick={() => {
                    setCreating(false);
                    setEditingPlanId(plan.id);
                  }}
                  type="button"
                >
                  <Pencil aria-hidden="true" size={14} /> {commonText.edit}
                </button>
              </div>
            </div>
            {plan.description ? <p>{plan.description}</p> : null}
            <dl>
              {plan.selector.thql ? (
                <>
                  <dt className="automation-plan-thql-label">{uiTerms.queryLanguage}</dt>
                  <dd className="automation-plan-thql-value">
                    <code>{plan.selector.thql}</code>
                  </dd>
                </>
              ) : null}
              {plan.selector.tags?.length ? (
                <>
                  <dt>{commonText.tags}</dt>
                  <dd>{plan.selector.tags.join(", ")}</dd>
                </>
              ) : null}
              {plan.selector.testCaseIds?.length ? (
                <>
                  <dt>{commonText.cases}</dt>
                  <dd>{plan.selector.testCaseIds.length}</dd>
                </>
              ) : null}
              {plan.launchNameTemplate ? (
                <>
                  <dt>{commonText.launch}</dt>
                  <dd>{plan.launchNameTemplate}</dd>
                </>
              ) : null}
            </dl>
          </article>
        ))}
        {data.plans.length === 0 && !creating ? (
          <EmptyAutomation
            icon={<ListFilter />}
            title={automationText.noPlansYet}
            copy={automationText.createThqlSelectionAutomatedCi}
            actionLabel={automationText.createFirstPlan}
            onAction={() => setCreating(true)}
          />
        ) : null}
      </div>
    </div>
  );
}
