import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "SubQ Synth",
  description:
    "A long-context harness for SubQ Savant: whole-repo synthesis, prefix-stable caching, local-first workspaces.",
  applicationName: "SubQ Synth",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#04060c",
};

/**
 * Apply the persisted theme and language before first paint so switching
 * themes never flashes the default one. Keep the storage key in sync with
 * lib/store.ts.
 */
const themeBoot = `(function(){try{
  var raw = localStorage.getItem("subq-synth");
  var saved = raw ? JSON.parse(raw).state : null;
  var theme = saved && saved.theme ? saved.theme : "deep-space";
  var lang = saved && saved.language ? saved.language : ((navigator.language || "en").toLowerCase().indexOf("zh") === 0 ? "zh" : "en");
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
}catch (e) {}})();`;

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
