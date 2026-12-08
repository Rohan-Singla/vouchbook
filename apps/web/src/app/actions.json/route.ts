import { ACTION_HEADERS, actionJson } from "@/lib/blink";

/**
 * Solana Actions discovery: a market page's URL maps to its action, so a blink client can unfurl it.
 * The action reads the id off the front of "/m/39-words", and /take/ is the old address, still shared.
 */
export function GET() {
  return actionJson({
    rules: [
      { pathPattern: "/m/*", apiPath: "/actions/take/*" },
      { pathPattern: "/take/*", apiPath: "/actions/take/*" },
    ],
  });
}

export const OPTIONS = () => new Response(null, { headers: ACTION_HEADERS });
