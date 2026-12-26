import { commonText } from "../../i18n/commonText.js";
import { runsText } from "../../i18n/runsText.js";
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { createTestPlan, updateTestPlan, type TestPlanReadModel } from "../../automationApi.js";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import {
  asThql,
  isNumeric,
  buildQuery,
  fields,
  isDynamic,
  newCondition,
  operators,
  ops,
  options,
  selectorLabel,
  type Condition
} from "./runFilters.js";
import {
  createRun,
  loadMilestones,
  milestoneLabel,
  planLabel,
  type Milestone,
  type Selector
} from "./runApi.js";
import { RunDialog } from "./RunDialog.js";
import { RunCasePreview, useRunCaseSelection } from "./RunCasePreview.js";

export type BuilderInput = {
  kind: "run" | "plan" | "filter";
  plan?: TestPlanReadModel;
  initialQuery?: string;
  folder?: string | undefined;
  caseView?: import("../../workspaceRouting.js").CaseView;
  initialName?: string;
  milestoneId?: string;
  ids?: string[];
};
type Props = {
  projectId: string;
  initial: BuilderInput;
  plans?: TestPlanReadModel[];
  writable: boolean;
  onClose: () => void;
  onFilter?: ((query: string) => void) | undefined;
  onPlanSaved?: (plan: TestPlanReadModel) => void;
};
const kindLabels = {
  filter: commonText.filter,
  plan: commonText.testPlan,
  run: commonText.testRun
};
const presets = [
  [runsText.automatedTestFailures, 'status in ["failed", "broken"]'],
  [runsText.noLaunches, "totalResults = 0"],
  ["Smoke", 'tag = "smoke"'],
  [runsText.highPriority, 'priority in ["high", "critical"]']
] as const;
function Conditions({
  value,
  onChange
}: {
  value: Condition[];
  onChange: (items: Condition[]) => void;
}) {
  const next = useRef(1);
  return (
    <>
      {value.map((item, index) => {
        const update = (patch: Partial<Condition>) =>
          onChange(value.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
        const choices = options[item.field];
        const number = index + 1;
        return (
          <div key={item.id} className="runs-condition">
            <select
              aria-label={commonText.field + " " + number}
              value={item.field}
              onChange={(e) => update(newCondition(item.id, e.target.value as Condition["field"]))}
            >
              {Object.entries(fields).map(([field, label]) => (
                <option key={field} value={field}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={runsText.operator + " " + number}
              value={item.op}
              onChange={(e) => update({ op: e.target.value as Condition["op"] })}
            >
              {operators(item.field).map((op) => (
                <option key={op} value={op}>
                  {ops[op]}
                </option>
              ))}
            </select>
            {choices ? (
              <select
                aria-label={commonText.value + " " + number}
                value={item.value}
                onChange={(e) => update({ value: e.target.value })}
              >
                {Object.entries(choices).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                required
                placeholder={commonText.value}
                aria-label={commonText.value + " " + number}
                type={isNumeric(item.field) ? "number" : "text"}
                step={item.field === "totalResults" ? 1 : "any"}
                min="0"
                value={item.value}
                onChange={(e) => update({ value: e.target.value })}
              />
            )}
            <button
              className="runs-square"
              type="button"
              aria-label={runsText.removeCondition + " " + number}
              onClick={() => onChange(value.filter((x) => x.id !== item.id))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        );
      })}
      <div>
        <button type="button" onClick={() => onChange([...value, newCondition(next.current++)])}>
          <Plus size={16} />
          {runsText.addCondition}
        </button>
      </div>
    </>
  );
}

export function RunBuilder({
  projectId,
  initial,
  plans = [],
  writable,
  onClose,
  onFilter,
  onPlanSaved
}: Props) {
  const [pickedPlan, setPickedPlan] = useState("");
  const activePlans = plans.filter((item) => item.status === "active");
  const [kind, setKind] = useState(initial.kind);
  const plan =
    initial.plan ??
    (kind === "run" ? activePlans.find((item) => item.id === pickedPlan) : undefined);
  const fromPlan = Boolean(plan && kind === "run");
  const [name, setName] = useState(initial.initialName ?? plan?.name ?? "");
  const [milestone, setMilestone] = useState(initial.milestoneId ?? "");
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [milestoneError, setMilestoneError] = useState(false);
  const [dynamic, setDynamic] = useState(!plan || isDynamic(plan.selector));
  const [base, setBase] = useState(initial.initialQuery ?? plan?.selector.thql ?? "");
  const [limitToIds, setLimitToIds] = useState(
    Boolean(initial.ids?.length || plan?.selector.testCaseIds?.length)
  );
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [match, setMatch] = useState<"and" | "or">("and");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const query = buildQuery(base, conditions, match);
  const ids = initial.ids ?? plan?.selector.testCaseIds;
  const tags = plan?.selector.tags;
  const scopedQuery =
    initial.caseView || initial.folder !== undefined
      ? asThql(query, initial.caseView, initial.folder)
      : query;
  const selector: Selector =
    fromPlan && plan
      ? { ...plan.selector }
      : {
          ...(limitToIds && ids?.length ? { testCaseIds: ids } : {}),
          ...(tags?.length ? { tags } : {}),
          ...(scopedQuery ? { thql: scopedQuery } : {})
        };
  if (!Object.keys(selector).length) selector.thql = 'view = "current"';
  const tooLong = scopedQuery.length > 4000;
  const valid = fromPlan || (conditions.every((x) => x.value.trim()) && !tooLong);
  const fixed = (kind === "plan" && !dynamic) || (kind === "run" && !fromPlan);
  const selection = useRunCaseSelection(projectId, selector, valid, fixed);
  const { current, selected, excluded } = selection;
  const renameOnly =
    kind === "plan" &&
    !dynamic &&
    plan &&
    !isDynamic(plan.selector) &&
    limitToIds &&
    !query &&
    !excluded.size;
  useEffect(() => {
    if (kind !== "run") return;
    let active = true;
    void loadMilestones(projectId)
      .then(({ items }) => {
        if (active) setMilestones(items.filter((x) => x.status === "open"));
      })
      .catch(() => {
        if (active) setMilestoneError(true);
      });
    return () => {
      active = false;
    };
  }, [projectId, kind]);

  const submit = async () => {
    if (!current?.data) return;
    if (kind === "filter") {
      onFilter?.(query);
      onClose();
      return;
    }
    const title = name.trim();
    if (!title) return setError(runsText.enterAName);
    const fixedSelector = { testCaseIds: selected.map((item) => item.id) };
    setBusy(true);
    setError(undefined);
    try {
      if (kind === "plan") {
        const body = { name: title, selector: dynamic ? selector : fixedSelector };
        const saved = plan
          ? await updateTestPlan(projectId, plan.id, renameOnly ? { name: title } : body)
          : await createTestPlan(projectId, body);
        if (onPlanSaved) onPlanSaved(saved);
        else window.location.hash = "#runs/plans";
      } else {
        const run = await createRun(projectId, {
          name: title,
          ...(milestone ? { milestoneId: milestone } : {}),
          ...(plan ? { testPlanId: plan.id } : { selector: fixedSelector })
        });
        window.location.hash = "#runs/" + encodeURIComponent(run.id);
      }
      onClose();
    } catch (e) {
      setError(toUserErrorMessage(e, runsText.cannotSaveCheckSelectionProject));
      setBusy(false);
    }
  };
  const submitLabel =
    kind === "filter"
      ? commonText.apply
      : kind === "plan"
        ? runsText.savePlan
        : commonText.createTestRun;
  const requiredItems = kind === "run" || (kind === "plan" && !dynamic && !renameOnly);
  const canSubmit =
    Boolean(current?.data) && (!requiredItems || (selected.length > 0 && selected.length <= 10000));
  return (
    <RunDialog
      withPreview
      title={
        kind === "filter"
          ? runsText.testCaseFilter
          : kind === "plan"
            ? plan
              ? runsText.editTestPlan
              : commonText.newTestPlan
            : runsText.newTestRun
      }
      onSubmit={() => void submit()}
      onClose={onClose}
      busy={busy}
      error={error}
      actions={
        <button type="submit" className="runs-primary" disabled={busy || !canSubmit}>
          {busy ? commonText.saving : submitLabel}
        </button>
      }
    >
      {onFilter && writable && (
        <div className="runs-switch">
          {(["filter", "plan", "run"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={kind === item}
              onClick={() => {
                setKind(item);
                setError(undefined);
              }}
            >
              {kindLabels[item]}
            </button>
          ))}
        </div>
      )}
      {activePlans.length > 0 && kind === "run" && !initial.plan && !initial.ids && (
        <label>
          {runsText.testCaseSource}
          <select
            aria-label={runsText.testCaseSource}
            value={pickedPlan}
            onChange={(e) => {
              const id = e.target.value;
              const previous = activePlans.find((p) => p.id === pickedPlan);
              const next = activePlans.find((p) => p.id === id);
              if (!name || name === previous?.name) setName(next?.name ?? "");
              setPickedPlan(id);
            }}
          >
            <option value="">{runsText.selectByConditions}</option>
            {activePlans.map((p) => (
              <option key={p.id} value={p.id}>
                {planLabel(p)}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== "filter" && (
        <div className="runs-pair">
          <label>
            {commonText.title}
            <input
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={runsText.preReleaseRegression}
            />
          </label>
          {kind === "run" ? (
            <label>
              {commonText.milestone}
              <select
                aria-label={commonText.milestone}
                value={milestone}
                onChange={(e) => setMilestone(e.target.value)}
              >
                <option value="">{runsText.noMilestone}</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {milestoneLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              {runsText.planMembership}
              <select
                aria-label={runsText.planMembership}
                value={dynamic ? "dynamic" : "fixed"}
                onChange={(e) => {
                  setDynamic(e.target.value === "dynamic");
                  if (e.target.value === "dynamic" && plan && !isDynamic(plan.selector))
                    setLimitToIds(false);
                }}
              >
                <option value="dynamic">{runsText.dynamic}</option>
                <option value="fixed">{runsText.fixed}</option>
              </select>
            </label>
          )}
        </div>
      )}
      {kind === "run" && milestoneError && (
        <span className="runs-error">{runsText.cannotLoadMilestones}</span>
      )}
      {kind === "plan" && (
        <p>{dynamic ? runsText.eachNewTestRunApplies : runsText.selectedTestCaseIdsWill}</p>
      )}
      {fromPlan && plan ? (
        <div className="runs-note">
          <strong>{planLabel(plan)}</strong>
          <p>{selectorLabel(plan.selector)}</p>
        </div>
      ) : (
        <div className="runs-conditions">
          {initial.folder !== undefined && (
            <p>
              {initial.folder
                ? runsText.folderAndSubfoldersPrefix + " " + initial.folder
                : runsText.onlyTestCasesOutsideFolders}
            </p>
          )}
          <div className="runs-between">
            <h3>{runsText.selectionCriteria}</h3>
            {conditions.length > 1 && (
              <select
                aria-label={runsText.matchConditions}
                value={match}
                onChange={(e) => setMatch(e.target.value === "and" ? "and" : "or")}
              >
                <option value="and">{runsText.allConditionsAnd}</option>
                <option value="or">{runsText.anyConditionOr}</option>
              </select>
            )}
          </div>
          {ids && (
            <label className="runs-check">
              <input
                type="checkbox"
                checked={limitToIds}
                onChange={(e) => setLimitToIds(e.target.checked)}
              />
              {runsText.originalTestCasesOnly}
              {ids.length})
            </label>
          )}
          {tags?.length ? (
            <span>
              {runsText.planTags} {tags.join(", ")}
            </span>
          ) : null}
          <div className="runs-actions">
            {presets.map(([label, expr]) => (
              <button
                key={label}
                type="button"
                aria-pressed={base === expr}
                onClick={() => setBase(base === expr ? "" : expr)}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            {runsText.baseThqlFilter}
            <input
              placeholder={runsText.allNonArchivedTestCases}
              maxLength={4000}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </label>
          <Conditions value={conditions} onChange={setConditions} />
          {conditions.length > 0 && valid && <code>{query}</code>}
        </div>
      )}
      <RunCasePreview
        selection={selection}
        tooLong={tooLong}
        requiredItems={requiredItems}
        renameOnly={Boolean(renameOnly)}
        originalCount={limitToIds && !query && !tags?.length ? ids?.length : undefined}
      />
    </RunDialog>
  );
}
