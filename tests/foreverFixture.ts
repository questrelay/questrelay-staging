import { readFile } from "node:fs/promises";

/** Exercise the same JSON and binary assets a desktop or web worker downloads. */
export async function fetchForeverFixture(url: string): Promise<Response> {
  const file = url.split("/").at(-1);
  const bytes = await readFile(new URL(`../public/data/forever/${file}`, import.meta.url));
  return new Response(new Uint8Array(bytes));
}
