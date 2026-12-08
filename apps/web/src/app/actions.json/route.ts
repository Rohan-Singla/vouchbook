import { ACTION_HEADERS, actionJson } from "@/lib/blink";

/** Solana Actions discovery: a market page's URL maps to its action, so a blink client can unfurl it. */
export function GET() {
  return actionJson({ rules: [{ pathPattern: "/take/*", apiPath: "/actions/take/*" }] });
}

export const OPTIONS = () => new Response(null, { headers: ACTION_HEADERS });
