"use client";

import { byteLength, shouldIncludeFile } from "./files";
import { estimateTokens, fingerprint } from "./context";
import type { IngestedFile, RejectedFile } from "./types";

export type Collected = {
  files: IngestedFile[];
  rejected: RejectedFile[];
};

async function readFileEntry(
  file: File,
  path: string,
  out: Collected,
): Promise<void> {
  const verdict = shouldIncludeFile(path, file.size);
  if (!verdict.ok) {
    out.rejected.push({ path, reason: verdict.reason });
    return;
  }
  try {
    // Word documents are containers: extract their text instead of reading bytes.
    const content = path.toLowerCase().endsWith(".docx")
      ? await (await import("./docx")).docxToText(await file.arrayBuffer())
      : await file.text();
    out.files.push({
      path,
      content,
      bytes: byteLength(content),
      hash: fingerprint(content),
      tokens: estimateTokens(content),
    });
  } catch {
    out.rejected.push({ path, reason: "could not read file" });
  }
}

async function readEntry(entry: FileSystemEntry, out: Collected): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    await readFileEntry(file, entry.fullPath.replace(/^\//, ""), out);
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns at most 100 entries per call; loop until empty.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (batch.length === 0) break;
      for (const child of batch) await readEntry(child, out);
    }
  }
}

export async function collectFromDataTransfer(
  items: DataTransferItemList,
): Promise<Collected> {
  const out: Collected = { files: [], rejected: [] };
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(items)) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  for (const entry of entries) await readEntry(entry, out);
  return out;
}

export async function collectFromFileList(list: FileList): Promise<Collected> {
  const out: Collected = { files: [], rejected: [] };
  for (const file of Array.from(list)) {
    const path =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    await readFileEntry(file, path, out);
  }
  return out;
}
