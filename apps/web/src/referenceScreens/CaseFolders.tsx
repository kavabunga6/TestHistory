import { catalogText } from "../i18n/catalogText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Folders,
  Inbox
} from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { RunDialog } from "./runs/RunDialog.js";
import "./CaseFolders.css";

export type CaseFolderControl = {
  path: string | undefined;
  items: Array<{ path: string; count: number }>;
  pending: boolean;
  select: (path: string | undefined) => void;
};

export const caseDragType = "application/x-testhistory-case";

export const cleanFolder = (raw: string) =>
  raw
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");

type FolderNode = { path: string; name: string; count: number; children: Map<string, FolderNode> };

function buildTree({ items, path }: CaseFolderControl) {
  const root = new Map<string, FolderNode>();
  let total = 0,
    loose = 0;
  // The facet already includes every parent, with descendants in its count.
  // Keep the active path reachable when a search has no matches.
  for (const entry of [...items, ...(path ? [{ path, count: 0 }] : [])]) {
    if (!entry.path) {
      loose = entry.count;
      total += loose;
      continue;
    }
    if (!entry.path.includes("/")) total += entry.count;
    let branch = root;
    let prefix = "";
    for (const part of entry.path.split("/")) {
      prefix = prefix ? prefix + "/" + part : part;
      const key = part.toLowerCase();
      const node: FolderNode = branch.get(key) ?? {
        path: prefix,
        name: part,
        count: 0,
        children: new Map()
      };
      if (prefix === entry.path) node.count = Math.max(entry.count, node.count);
      branch.set(key, node);
      branch = node.children;
    }
  }
  return { root, total, loose };
}

export function CaseFolders({
  control,
  writable,
  onDropCase
}: {
  control: CaseFolderControl;
  writable: boolean;
  onDropCase: (id: string, path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [newPath, setNewPath] = useState<string>();
  const [hover, setHover] = useState<string>();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const selected = control.path;
  const { root, total, loose } = useMemo(() => buildTree(control), [control.items, control.path]);
  const choose = (path: string | undefined) => {
    setExpanded(false);
    setCollapsed(
      (previous) =>
        new Set(
          [...previous].filter(
            (item) => !path?.toLowerCase().startsWith(item + "/") && item !== path?.toLowerCase()
          )
        )
    );
    control.select(path);
  };
  function drop(event: DragEvent, path: string) {
    event.preventDefault();
    setHover(undefined);
    const id = event.dataTransfer.getData(caseDragType);
    if (writable && id) onDropCase(id, path);
  }
  const row = (
    path: string | undefined,
    name: string,
    count: number,
    depth = 0,
    children?: Map<string, FolderNode>
  ) => {
    const key = path?.toLowerCase();
    const active = key === selected?.toLowerCase();
    const hasChildren = Boolean(children?.size);
    const open = key === undefined || !collapsed.has(key);
    const Icon = path === undefined ? Folders : path === "" ? Inbox : active ? FolderOpen : Folder;
    const label = path || name;
    return (
      <li key={key ?? "all/"}>
        <div
          className="case-tree__row"
          data-active={active}
          data-hover={path !== undefined && hover === path}
          style={{ paddingInlineStart: Math.min(depth, 5) * 14 }}
          onDragOver={(event) => {
            if (writable && path !== undefined && event.dataTransfer.types.includes(caseDragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setHover(path);
            }
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setHover(undefined);
          }}
          onDrop={(event) => {
            if (path !== undefined) drop(event, path);
          }}
        >
          {hasChildren && key !== undefined ? (
            <button
              type="button"
              className="case-tree__expand"
              aria-label={(open ? commonText.collapse + " " : commonText.expand + " ") + label}
              aria-expanded={open}
              onClick={() => {
                const next = new Set(collapsed);
                if (open) next.add(key);
                else next.delete(key);
                setCollapsed(next);
              }}
            >
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : (
            <span className="case-tree__expand" />
          )}
          <button
            type="button"
            className="case-tree__link"
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => choose(path)}
          >
            <Icon size={16} aria-hidden="true" />
            <span>{name}</span>
            <small>{count.toLocaleString(locale)}</small>
          </button>
        </div>
        {hasChildren && open && children && <ul>{branch(children, depth + 1)}</ul>}
      </li>
    );
  };
  function branch(children: Map<string, FolderNode>, depth: number): React.ReactNode {
    return Array.from(children.values(), (item) =>
      row(item.path, item.name, item.count, depth, item.children)
    );
  }
  const clean = newPath === undefined ? "" : cleanFolder(newPath);
  const exists =
    clean !== "" && control.items.some((item) => item.path.toLowerCase() === clean.toLowerCase());
  return (
    <nav className="case-tree" data-expanded={expanded} aria-label={catalogText.testCaseFolders}>
      <header>
        <h2>{catalogText.folders}</h2>
        <button
          type="button"
          className="case-tree__toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Folders size={17} />
          <span>
            {selected === undefined ? catalogText.allFolders : selected || catalogText.noFolder}
          </span>
          <ChevronDown size={16} />
        </button>
        {writable && (
          <button
            type="button"
            className="case-tree__add"
            title={catalogText.newFolder}
            aria-label={catalogText.newFolder}
            onClick={() => setNewPath(selected ? selected + "/" : "")}
          >
            <FolderPlus size={18} />
          </button>
        )}
      </header>
      <ul>
        {row(undefined, catalogText.allFolders, total)}
        {row("", catalogText.noFolder, loose)}
        {branch(root, 0)}
      </ul>
      {newPath !== undefined && (
        <RunDialog
          title={catalogText.newFolder}
          onClose={() => setNewPath(undefined)}
          onSubmit={() => {
            if (!clean) return;
            setNewPath(undefined);
            choose(clean);
          }}
          actions={
            <button type="submit" className="runs-primary" disabled={!clean}>
              {exists ? catalogText.openFolder : catalogText.createFolder}
            </button>
          }
        >
          <label>
            {catalogText.folderPath}
            <input
              required
              maxLength={200}
              value={newPath}
              onChange={(event) => setNewPath(event.target.value)}
              placeholder={catalogText.forExamplePaymentsCards}
            />
          </label>
          <p>
            {exists
              ? catalogText.thisPathAlreadyExists
              : catalogText.separateFolderLevelsFolderSaved}
          </p>
        </RunDialog>
      )}
    </nav>
  );
}
