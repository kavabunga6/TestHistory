import { storedMetrics } from "./dashboardStorageValues.js";
import { useMemo, useState } from "react";

import { useDashboardStorage } from "./useDashboardPreferences.js";
import type {
  SavedDashboardWidget,
  WidgetDraft,
  WidgetKind,
  WidgetTypeOption
} from "./DashboardReferenceModel.js";
import { defaultDashboardWidgets, emptyDraft, widgetTypes } from "./DashboardReferenceModel.js";
import { updateWidgetDraft, widgetUnavailableReason } from "./DashboardReferenceQuery.js";

export function useDashboardWidgetActions() {
  const [composer, setComposer] = useState<{ id: string; editing: boolean } | null>(null);
  const [selectedWidgetKind, setSelectedWidgetKind] = useState<WidgetKind | null>(null);
  const [draft, setDraft] = useState<WidgetDraft>(emptyDraft);
  const [widgetPendingDelete, setWidgetPendingDelete] = useState<SavedDashboardWidget | null>(null);
  const storage = useDashboardStorage();
  const savedWidgets = storage.data?.widgets ?? defaultDashboardWidgets;
  const selectedWidgetType = useMemo(
    () => widgetTypes.find((type) => type.id === selectedWidgetKind) ?? null,
    [selectedWidgetKind]
  );

  const openComposer = () => {
    setDraft(emptyDraft);
    // Keep the same ID when a write succeeds but its acknowledgement is lost.
    const id = "dashboard-widget-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
    setComposer({ id, editing: false });
    setSelectedWidgetKind(null);
  };

  const openEditor = (widget: SavedDashboardWidget) => {
    setDraft(
      updateWidgetDraft(
        {
          entity: widget.entity,
          groupBy: widget.groupBy,
          metric: widget.metric,
          thql: widget.thql,
          title: widget.title
        },
        {}
      )
    );
    setComposer({ id: widget.id, editing: true });
    setSelectedWidgetKind(widget.kind);
  };

  const closeComposer = () => {
    setComposer(null);
    setSelectedWidgetKind(null);
  };

  const selectWidgetType = (type: WidgetTypeOption) => {
    setSelectedWidgetKind(type.id);
    setDraft((current) => ({
      ...current,
      groupBy: emptyDraft.groupBy,
      metric: storedMetrics[type.defaultMetric],
      title: type.title,
      thql: type.thqlTemplate
    }));
  };

  const saveWidget = async () => {
    if (!composer || !selectedWidgetType) {
      return;
    }

    const title = draft.title.trim();
    const thql = draft.thql.trim();

    if (
      title.length === 0 ||
      thql.length === 0 ||
      widgetUnavailableReason({ ...draft, kind: selectedWidgetType.id })
    ) {
      return;
    }

    const widget: SavedDashboardWidget = {
      ...draft,
      id: composer.id,
      kind: selectedWidgetType.id,
      title,
      thql
    };

    if (await storage.commit({ kind: "personal", id: widget.id, value: widget })) closeComposer();
  };

  const deleteWidget = (widgetId: string) => {
    const widget = savedWidgets.find((item) => item.id === widgetId);
    if (!widget) {
      return;
    }
    setWidgetPendingDelete(widget);
  };

  const cancelWidgetDelete = () => {
    setWidgetPendingDelete(null);
  };

  const confirmWidgetDelete = async () => {
    if (!widgetPendingDelete) {
      return;
    }
    if (await storage.commit({ kind: "personal", id: widgetPendingDelete.id, value: undefined }))
      setWidgetPendingDelete(null);
  };

  return {
    savedWidgets,
    openComposer,
    openEditor,
    deleteWidget,
    composer: composer && {
      draft,
      isEditing: composer.editing,
      onBack: () => setSelectedWidgetKind(null),
      onClose: closeComposer,
      onDraftChange: setDraft,
      onSave: saveWidget,
      onSelect: selectWidgetType,
      selectedWidgetType
    },
    deletion: widgetPendingDelete && {
      onCancel: cancelWidgetDelete,
      onConfirm: confirmWidgetDelete,
      widget: widgetPendingDelete
    }
  };
}
