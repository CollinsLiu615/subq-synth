import type { MessageKey } from "./i18n";

/**
 * Built-in capability packs. They are toggled in Settings and enforced on the
 * server: the client sends what it disabled, the route filters accordingly.
 */
export type PluginId =
  | "repoMap"
  | "skills"
  | "subagent"
  | "webFetch"
  | "todo"
  | "git"
  | "runCommand"
  | "planMode";

export type PluginDef = {
  id: PluginId;
  labelKey: MessageKey;
  hintKey: MessageKey;
  group: "context" | "tools" | "ui";
  defaultEnabled: boolean;
};

export const PLUGINS: PluginDef[] = [
  {
    id: "repoMap",
    labelKey: "plugin.repoMap",
    hintKey: "plugin.repoMap.hint",
    group: "context",
    defaultEnabled: true,
  },
  {
    id: "skills",
    labelKey: "plugin.skills",
    hintKey: "plugin.skills.hint",
    group: "ui",
    defaultEnabled: true,
  },
  {
    id: "planMode",
    labelKey: "plugin.planMode",
    hintKey: "plugin.planMode.hint",
    group: "ui",
    defaultEnabled: true,
  },
  {
    id: "subagent",
    labelKey: "plugin.subagent",
    hintKey: "plugin.subagent.hint",
    group: "tools",
    defaultEnabled: true,
  },
  {
    id: "webFetch",
    labelKey: "plugin.webFetch",
    hintKey: "plugin.webFetch.hint",
    group: "tools",
    defaultEnabled: true,
  },
  {
    id: "todo",
    labelKey: "plugin.todo",
    hintKey: "plugin.todo.hint",
    group: "tools",
    defaultEnabled: true,
  },
  {
    id: "git",
    labelKey: "plugin.git",
    hintKey: "plugin.git.hint",
    group: "tools",
    defaultEnabled: true,
  },
  {
    id: "runCommand",
    labelKey: "plugin.runCommand",
    hintKey: "plugin.runCommand.hint",
    group: "tools",
    defaultEnabled: true,
  },
];

/** Which tool each plugin gates (context/UI plugins gate no tool). */
export const TOOL_PLUGIN: Partial<Record<PluginId, string>> = {
  subagent: "spawn_subagent",
  webFetch: "fetch_url",
  todo: "todo_write",
  git: "git",
  runCommand: "run_command",
};

export function defaultPlugins(): Record<PluginId, boolean> {
  return Object.fromEntries(
    PLUGINS.map((plugin) => [plugin.id, plugin.defaultEnabled]),
  ) as Record<PluginId, boolean>;
}

export function normalizePlugins(value: unknown): Record<PluginId, boolean> {
  const defaults = defaultPlugins();
  if (!value || typeof value !== "object") return defaults;
  const raw = value as Record<string, unknown>;
  for (const plugin of PLUGINS) {
    if (typeof raw[plugin.id] === "boolean") {
      defaults[plugin.id] = raw[plugin.id] as boolean;
    }
  }
  return defaults;
}

export function disabledToolNames(plugins: Record<PluginId, boolean>): string[] {
  return Object.entries(TOOL_PLUGIN)
    .filter(([id]) => plugins[id as PluginId] === false)
    .map(([, tool]) => tool)
    .filter((tool): tool is string => Boolean(tool));
}
