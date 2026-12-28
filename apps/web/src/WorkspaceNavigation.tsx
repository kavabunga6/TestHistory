import { uiTerms } from "./i18n/interfaceTerms.js";
import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import React from "react";
import {
  Activity,
  ListTree,
  BarChart3,
  BookOpen,
  Bug,
  ChevronsUpDown,
  FolderKanban,
  LayoutDashboard,
  ClipboardCheck,
  ListChecks,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Workflow,
  X
} from "lucide-react";

import { AccountMenu } from "./Account.js";
import { modeLabels, type WorkspaceMode } from "./workspaceRouting.js";
import "./WorkspaceNavigation.css";

const compactNavigationKey = "testhistory.navigation.compact";
function compactPreference() {
  try {
    return globalThis.localStorage?.getItem(compactNavigationKey) === "true";
  } catch {
    return false;
  }
}

function ProductMark() {
  return (
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none">
      <rect x="1" y="1" width="34" height="34" rx="11" fill="#466CF6" />
      <path d="M9 10.5H22" stroke="#9EE4FF" strokeWidth="3" strokeLinecap="round" />
      <path d="M9 18H15" stroke="#9EE4FF" strokeWidth="3" strokeLinecap="round" />
      <path
        d="M12 23L16.5 27L27 14"
        stroke="white"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type NavItem = {
  mode: WorkspaceMode;
  label: string;
  icon: React.ReactNode;
};

const testingNav: NavItem[] = [
  { mode: "dashboard", label: commonText.dashboards, icon: <LayoutDashboard size={18} /> },
  { mode: "case", label: commonText.testCases, icon: <ListChecks size={18} /> },
  { mode: "runs", label: commonText.testRuns, icon: <ClipboardCheck size={18} /> },
  { mode: "launch", label: commonText.launches, icon: <Activity size={18} /> },
  { mode: "defects", label: commonText.defects, icon: <Bug size={18} /> },
  { mode: "automation", label: commonText.automation, icon: <Workflow size={18} /> }
];

const projectNav: NavItem[] = [
  { mode: "projects", label: commonText.projects, icon: <BookOpen size={18} /> },
  { mode: "analytics", label: commonText.analytics, icon: <BarChart3 size={18} /> },
  { mode: "operations", label: commonText.operations, icon: <ListTree size={18} /> },
  { mode: "settings", label: commonText.settings, icon: <Settings size={18} /> }
];

export function WorkspaceNavigation({
  activeMode,
  onModeChange,
  onOpenTypographySettings,
  selectedProjectName
}: {
  activeMode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  onOpenTypographySettings?: (() => void) | undefined;
  selectedProjectName?: string | undefined;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const mobileMenuButtonRef = React.useRef<HTMLButtonElement>(null);
  const sidebarRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }

    const sidebar = sidebarRef.current;
    const initialFocus =
      sidebar?.querySelector<HTMLButtonElement>(".nav-link.active") ??
      sidebar?.querySelector<HTMLButtonElement>(".sidebar-mobile-close");
    initialFocus?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
        return;
      }

      if (event.key !== "Tab" || sidebar === null) {
        return;
      }

      const focusable = Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        return;
      }
      if (!sidebar.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const media = window.matchMedia?.("(max-width: 820px)");
    const onWidthChange = () => {
      if (media !== undefined && !media.matches) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    media?.addEventListener("change", onWidthChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      media?.removeEventListener("change", onWidthChange);
    };
  }, [mobileMenuOpen]);

  const closeMobileMenu = () => {
    if (!mobileMenuOpen) {
      return;
    }
    setMobileMenuOpen(false);
    mobileMenuButtonRef.current?.focus();
  };

  return (
    <>
      <Sidebar
        activeMode={activeMode}
        mobileMenuOpen={mobileMenuOpen}
        onCloseMobileMenu={closeMobileMenu}
        onModeChange={(nextMode) => {
          closeMobileMenu();
          onModeChange(nextMode);
        }}
        onOpenTypographySettings={
          onOpenTypographySettings === undefined
            ? undefined
            : () => {
                closeMobileMenu();
                onOpenTypographySettings();
              }
        }
        selectedProjectName={selectedProjectName}
        sidebarRef={sidebarRef}
      />
      {mobileMenuOpen ? (
        <button
          className="mobile-navigation-backdrop"
          type="button"
          aria-label={workspaceText.closeNavigationMenu}
          tabIndex={-1}
          onClick={closeMobileMenu}
        />
      ) : null}
      <header className="mobile-shell-header">
        <button
          className="mobile-shell-brand"
          type="button"
          aria-label={workspaceText.goToDashboards}
          title={workspaceText.goToDashboards}
          onClick={() => onModeChange("dashboard")}
        >
          <span className="mobile-shell-brand__mark" aria-hidden="true">
            <ProductMark />
          </span>
          <strong>{uiTerms.product}</strong>
        </button>
        <div className="mobile-shell-current">
          <span title={selectedProjectName}>{selectedProjectName ?? commonText.section}</span>
          <strong>{modeLabels[activeMode]}</strong>
        </div>
        <button
          className="mobile-shell-menu-button"
          type="button"
          ref={mobileMenuButtonRef}
          aria-controls="workspace-navigation"
          aria-expanded={mobileMenuOpen}
          tabIndex={mobileMenuOpen ? -1 : 0}
          aria-label={
            mobileMenuOpen ? workspaceText.closeNavigationMenu : workspaceText.openNavigationMenu
          }
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>
    </>
  );
}

function Sidebar({
  activeMode,
  mobileMenuOpen,
  onCloseMobileMenu,
  onModeChange,
  onOpenTypographySettings,
  selectedProjectName,
  sidebarRef
}: {
  activeMode: WorkspaceMode;
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  onModeChange: (mode: WorkspaceMode) => void;
  onOpenTypographySettings?: (() => void) | undefined;
  selectedProjectName?: string | undefined;
  sidebarRef: React.RefObject<HTMLElement | null>;
}) {
  const [compact, setCompact] = React.useState(compactPreference);
  const toggleLabel = compact ? workspaceText.expandMenu : workspaceText.collapseMenu;
  React.useLayoutEffect(() => {
    const navigation = sidebarRef.current?.querySelector<HTMLElement>(".sidebar-navigation");
    const item = navigation?.querySelector<HTMLElement>(".nav-link.active");
    if (!navigation || !item) return;
    function reveal() {
      const bounds = navigation!.getBoundingClientRect();
      const selected = item!.getBoundingClientRect();
      if (selected.bottom > bounds.bottom)
        navigation!.scrollTop += selected.bottom - bounds.bottom + 8;
      else if (selected.top < bounds.top) navigation!.scrollTop -= bounds.top - selected.top + 8;
    }
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(navigation);
    observer.observe(item);
    return () => observer.disconnect();
  }, [activeMode, compact, sidebarRef, selectedProjectName]);
  function toggleCompact() {
    setCompact(!compact);
    try {
      globalThis.localStorage.setItem(compactNavigationKey, String(!compact));
    } catch {
      // Session-only layout when browser storage is unavailable.
    }
  }
  return (
    <aside
      className={`sidebar ${mobileMenuOpen ? "sidebar--mobile-open" : ""} ${compact ? "sidebar--compact" : ""}`}
      id="workspace-navigation"
      role={mobileMenuOpen ? "dialog" : undefined}
      aria-modal={mobileMenuOpen ? true : undefined}
      aria-label={workspaceText.sectionNavigation}
      ref={sidebarRef}
    >
      <div className="brand">
        <button
          className="brand-home"
          type="button"
          aria-label={workspaceText.goToDashboards}
          title={workspaceText.goToDashboards}
          onClick={() => onModeChange("dashboard")}
        >
          <ProductMark />
          <strong>{uiTerms.product}</strong>
        </button>
        <button
          type="button"
          className="sidebar-resize"
          aria-expanded={!compact}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={toggleCompact}
        >
          {compact ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <button
          className="sidebar-mobile-close"
          type="button"
          aria-label={workspaceText.closeNavigationMenu}
          onClick={onCloseMobileMenu}
        >
          <X size={20} />
        </button>
      </div>

      <div className="sidebar-navigation">
        {selectedProjectName !== undefined ? (
          <div className="sidebar-project-context">
            <button
              className="sidebar-current-project"
              type="button"
              title={workspaceText.openProjectsCurrentProject(selectedProjectName)}
              onClick={() => onModeChange("projects")}
            >
              <span className="sidebar-current-project__icon" aria-hidden="true">
                <FolderKanban size={17} />
              </span>
              <span className="sidebar-project-name">
                <small>{commonText.currentProject}</small>
                <strong>{selectedProjectName}</strong>
              </span>
              <ChevronsUpDown aria-hidden="true" size={15} />
            </button>
          </div>
        ) : null}

        <nav className="nav-group" aria-label={workspaceText.mainNavigation}>
          <span className="nav-caption">{workspaceText.testing}</span>
          {testingNav.map((item) => (
            <NavButton
              active={activeMode === item.mode}
              item={item}
              key={item.mode}
              onClick={onModeChange}
            />
          ))}
        </nav>

        <nav className="nav-group" aria-label={workspaceText.projectNavigation}>
          <span className="nav-caption">{workspaceText.management}</span>
          {projectNav.map((item) => (
            <NavButton
              active={activeMode === item.mode}
              item={item}
              key={item.mode}
              onClick={onModeChange}
            />
          ))}
        </nav>
      </div>

      <div className="sidebar-footer">
        <AccountMenu
          onOpenTypographySettings={onOpenTypographySettings}
          onOpenProfile={onCloseMobileMenu}
        />
      </div>
    </aside>
  );
}

function NavButton({
  active,
  item,
  onClick
}: {
  active: boolean;
  item: NavItem;
  onClick: (mode: WorkspaceMode) => void;
}) {
  return (
    <button
      className={`nav-link ${active ? "active" : ""}`}
      title={item.label}
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={() => onClick(item.mode)}
    >
      {item.icon}
      <span>{item.label}</span>
    </button>
  );
}
