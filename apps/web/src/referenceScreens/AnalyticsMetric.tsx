import type { ReactNode } from "react";

export function MetricTile({
  icon,
  label,
  note,
  tone,
  value
}: {
  icon: ReactNode;
  label: string;
  note?: string;
  tone: "accent" | "broken" | "failed" | "passed";
  value: string | number;
}) {
  return (
    <article className={`analytics-reference-metric analytics-reference-metric--${tone}`}>
      <span aria-hidden="true">{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        {note && <em>{note}</em>}
      </div>
    </article>
  );
}
