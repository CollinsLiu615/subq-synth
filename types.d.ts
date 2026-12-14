declare module "fake-indexeddb/auto";

declare module "mammoth" {
  export function extractRawText(input: {
    arrayBuffer?: ArrayBuffer;
    buffer?: Uint8Array;
    path?: string;
  }): Promise<{ value: string; messages: unknown[] }>;
}
