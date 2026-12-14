import { uid } from "./ids";
import type { WorkspaceData } from "./types";

export const WORKSPACE_BUNDLE_FORMAT = "subq-synth-workspace";
export const WORKSPACE_BUNDLE_VERSION = 1;

type Bundle = {
  format: typeof WORKSPACE_BUNDLE_FORMAT;
  version: number;
  exportedAt: number;
  workspace: WorkspaceData;
};

export function exportWorkspace(data: WorkspaceData): string {
  const bundle: Bundle = {
    format: WORKSPACE_BUNDLE_FORMAT,
    version: WORKSPACE_BUNDLE_VERSION,
    exportedAt: Date.now(),
    workspace: data,
  };
  return JSON.stringify(bundle, null, 2);
}

function isWorkspaceData(value: unknown): value is WorkspaceData {
  const w = value as WorkspaceData;
  return (
    Boolean(w) &&
    typeof w === "object" &&
    typeof w.name === "string" &&
    Array.isArray(w.files) &&
    w.files.every(
      (file) =>
        file &&
        typeof file.path === "string" &&
        typeof file.content === "string" &&
        typeof file.bytes === "number",
    ) &&
    Array.isArray(w.conversations) &&
    w.conversations.every(
      (conversation) =>
        conversation &&
        typeof conversation.id === "string" &&
        Array.isArray(conversation.messages),
    ) &&
    (w.context === null || typeof w.context === "string") &&
    (w.contextMeta === null || typeof w.contextMeta === "object")
  );
}

/**
 * Validate an exported bundle and give it a fresh identity, so importing it
 * twice never overwrites the original workspace.
 */
export function parseWorkspaceBundle(
  text: string,
): { ok: true; workspace: WorkspaceData } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON." };
  }
  const bundle = raw as Partial<Bundle>;
  if (bundle.format !== WORKSPACE_BUNDLE_FORMAT) {
    return { ok: false, error: "Not a SubQ Synth workspace bundle." };
  }
  if (!isWorkspaceData(bundle.workspace)) {
    return { ok: false, error: "The workspace bundle is missing required data." };
  }

  const workspace = bundle.workspace;
  const files = workspace.files;
  const present = new Set(files.map((file) => file.path));
  const conversations = workspace.conversations.length
    ? workspace.conversations
    : [{ id: uid(), name: "New chat", createdAt: Date.now(), updatedAt: Date.now(), messages: [] }];
  const active =
    conversations.find((c) => c.id === workspace.activeConversationId) ?? conversations[0];

  return {
    ok: true,
    workspace: {
      ...workspace,
      id: uid(),
      name: `${workspace.name} (imported)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      selectedPaths: (workspace.selectedPaths ?? files.map((f) => f.path)).filter((p) =>
        present.has(p),
      ),
      rootPath: typeof workspace.rootPath === "string" ? workspace.rootPath : "",
      contextBaseline:
        workspace.contextBaseline && typeof workspace.contextBaseline === "object"
          ? workspace.contextBaseline
          : {},
      report: typeof workspace.report === "string" ? workspace.report : "",
      usageLog: Array.isArray(workspace.usageLog) ? workspace.usageLog : [],
      hasRules: Boolean(workspace.hasRules),
      conversations,
      activeConversationId: active.id,
    },
  };
}
