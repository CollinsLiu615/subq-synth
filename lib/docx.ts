import { extractRawText } from "mammoth";

/**
 * Extract plain text from a .docx container. mammoth's browser build takes an
 * ArrayBuffer while its Node build takes a Buffer, so pick per environment.
 */
export async function docxToText(data: ArrayBuffer): Promise<string> {
  const result = await extractRawText(
    typeof window !== "undefined"
      ? { arrayBuffer: data }
      : { buffer: new Uint8Array(data) },
  );
  return result.value;
}

export function isDocxPath(path: string): boolean {
  return path.toLowerCase().endsWith(".docx");
}
