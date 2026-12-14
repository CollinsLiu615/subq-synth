import { comparePaths } from "./context";
import type { IngestedFile } from "./types";

export type FileTreeNode = {
  name: string;
  path: string;
  isFile: boolean;
  bytes: number;
  /** Number of files at or under this node. */
  files: number;
  children: FileTreeNode[];
};

export type FlatRow = FileTreeNode & { depth: number };

/** Build a directory tree from flat workspace paths. */
export function buildFileTree(files: IngestedFile[]): FileTreeNode {
  const root: FileTreeNode = {
    name: "",
    path: "",
    isFile: false,
    bytes: 0,
    files: 0,
    children: [],
  };

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let node = root;
    node.files += 1;
    node.bytes += file.bytes;
    parts.forEach((part, index) => {
      const isFile = index === parts.length - 1;
      const path = parts.slice(0, index + 1).join("/");
      let child = node.children.find((c) => c.name === part && c.isFile === isFile);
      if (!child) {
        child = { name: part, path, isFile, bytes: 0, files: 0, children: [] };
        node.children.push(child);
      }
      child.files += 1;
      child.bytes += file.bytes;
      node = child;
    });
  }

  sortTree(root);
  return root;
}

function sortTree(node: FileTreeNode): void {
  node.children.sort(
    (a, b) => Number(a.isFile) - Number(b.isFile) || comparePaths(a.name, b.name),
  );
  for (const child of node.children) sortTree(child);
}

/** Visible rows for a virtual list, given the expanded directories. */
export function flattenTree(root: FileTreeNode, expanded: Set<string>): FlatRow[] {
  const rows: FlatRow[] = [];
  const visit = (node: FileTreeNode, depth: number) => {
    for (const child of node.children) {
      rows.push({ ...child, depth });
      if (!child.isFile && expanded.has(child.path)) visit(child, depth + 1);
    }
  };
  visit(root, 0);
  return rows;
}

/** Every file path under a node, in tree order. */
export function collectFiles(node: FileTreeNode): string[] {
  if (node.isFile) return [node.path];
  return node.children.flatMap(collectFiles);
}

export function selectionState(
  node: FileTreeNode,
  selected: Set<string>,
): "none" | "some" | "all" {
  const files = collectFiles(node);
  if (files.length === 0) return "none";
  const count = files.filter((path) => selected.has(path)).length;
  if (count === 0) return "none";
  return count === files.length ? "all" : "some";
}
