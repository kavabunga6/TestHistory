import { Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import "./ManagementHeader.css";

type HeaderProps = {
  icon: LucideIcon;
  title: string;
  titleId?: string;
  badge?: ReactNode;
  description: ReactNode;
  children?: ReactNode;
};

export function ManagementHeader({
  icon: Icon,
  title,
  titleId,
  badge,
  description,
  children
}: HeaderProps) {
  return (
    <header className="management-header">
      <div className="management-header__identity">
        <Icon size={22} aria-hidden="true" />
        <div>
          <div className="management-header__title">
            <h1 id={titleId}>{title}</h1>
            {badge}
          </div>
          <p>{description}</p>
        </div>
      </div>
      {children && <div className="management-header__actions">{children}</div>}
    </header>
  );
}

type SearchProps = {
  label: string;
  placeholder: string;
  maxLength?: number;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
};

export function ManagementSearch({
  label,
  placeholder,
  maxLength,
  value,
  disabled,
  onChange
}: SearchProps) {
  return (
    <label className="management-search">
      <Search size={17} aria-hidden="true" />
      <span className="management-sr-only">{label}</span>
      <input
        type="search"
        aria-label={label}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
