"use client";

import {
  Children,
  Fragment,
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { useSynthStore } from "@/lib/store";
import { cn } from "@/lib/cn";

const PathsContext = createContext<Set<string>>(new Set());

const PATH_SOURCE = String.raw`([\w./@-]+\.[a-zA-Z0-9]{1,8})(?::(\d+))?`;

function FileRef({
  target,
  line,
  label,
  code = false,
}: {
  target: string;
  line?: number;
  label: string;
  code?: boolean;
}) {
  const paths = useContext(PathsContext);
  const openFileAt = useSynthStore((s) => s.openFileAt);
  if (!paths.has(target)) return <>{label}</>;
  return (
    <button
      type="button"
      onClick={() => openFileAt(target, line)}
      title={`Open ${target}${line ? `:${line}` : ""}`}
      className={cn(
        "inline text-left text-[var(--accent)] underline decoration-dotted underline-offset-2 transition hover:text-[var(--ink)]",
        code && "font-mono",
      )}
    >
      {label}
    </button>
  );
}

/** Wrap path[:line] mentions inside a text node, leaving everything else alone. */
function linkify(children: ReactNode, keyPrefix: string): ReactNode {
  return Children.map(children, (child, childIndex) => {
    if (typeof child !== "string") return child;
    const pattern = new RegExp(PATH_SOURCE, "g");
    const parts: ReactNode[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(child)) !== null) {
      const [full, path, line] = match;
      if (match.index > last) parts.push(child.slice(last, match.index));
      parts.push(
        <FileRef
          key={`${keyPrefix}-${childIndex}-${match.index}`}
          target={path}
          line={line ? Number(line) : undefined}
          label={full}
        />,
      );
      last = match.index + full.length;
    }
    if (parts.length === 0) return child;
    if (last < child.length) parts.push(child.slice(last));
    return <Fragment key={`${keyPrefix}-${childIndex}`}>{parts}</Fragment>;
  });
}

/**
 * Markdown with clickable file references: `path/to/file.ts:42` in prose or
 * inline code opens the file drawer at that line, but only for files that are
 * actually in the workspace (no dead links from prose like "e.g.").
 */
export function MarkdownView({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  const files = useSynthStore((s) => s.files);
  const paths = useMemo(() => new Set(files.map((file) => file.path)), [files]);

  const components: Components = {
    p: ({ children }) => <p>{linkify(children, "p")}</p>,
    li: ({ children }) => <li>{linkify(children, "li")}</li>,
    td: ({ children }) => <td>{linkify(children, "td")}</td>,
    code: ({ className, children, ...props }) => {
      const text = String(children);
      if (
        !className &&
        new RegExp(`^${PATH_SOURCE}$`).test(text)
      ) {
        const [path, line] = text.split(":");
        return (
          <FileRef
            target={path}
            line={line ? Number(line) : undefined}
            label={text}
            code
          />
        );
      }
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    },
  };

  return (
    <div className={className}>
      <PathsContext.Provider value={paths}>
        <Markdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
          components={components}
        >
          {children}
        </Markdown>
      </PathsContext.Provider>
    </div>
  );
}
