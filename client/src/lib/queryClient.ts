// ─────────────────────────────────────────────────────────────────────────────
// Query/mutation dispatch — the glue between React Query and the direct
// Supabase functions in api.ts. Components keep using the familiar
// apiRequest("POST", "/api/bets", payload) style; this file routes those
// calls to client-side functions so the app needs no backend server.
// ─────────────────────────────────────────────────────────────────────────────

import { QueryClient, QueryFunction } from "@tanstack/react-query"; // server-state cache
import {
  getBets,
  createBet,
  updateBet,
  deleteBet,
  getMonthlyBaselines,
  upsertMonthlyBaseline,
  deleteMonthlyBaseline,
} from "./api"; // direct-Supabase implementations

// Read queries: maps the queryKey URL pattern to its loader function.
const queryDispatch: Record<string, () => Promise<any>> = {
  "/api/bets": getBets, // the full bet list
  "/api/monthly-baselines": getMonthlyBaselines, // historical monthly totals
};

// Route a REST-style call to the matching client-side function.
export async function apiRequest(
  method: string, // HTTP verb, used for dispatch
  url: string, // REST-style path
  data?: unknown | undefined, // request payload
): Promise<Response> {
  // Route to the appropriate client-side function based on URL + method.
  // Returns a Response-like object so existing callers that `await res.json()` work.
  let result: unknown;

  if (method === "POST" && url === "/api/bets") {
    result = await createBet(data); // create a new bet
  } else if (method === "PATCH" && url.startsWith("/api/bets/")) {
    const id = Number(url.split("/").pop()); // bet id from the URL
    result = await updateBet(id, data); // partial update
  } else if (method === "DELETE" && url.startsWith("/api/bets/")) {
    const id = Number(url.split("/").pop()); // bet id from the URL
    await deleteBet(id); // remove the bet
    result = null;
  } else if (method === "POST" && url === "/api/monthly-baselines") {
    result = await upsertMonthlyBaseline(data); // save a month's figure
  } else if (method === "DELETE" && url.startsWith("/api/monthly-baselines/")) {
    const month = decodeURIComponent(url.split("/").pop()!); // "YYYY-MM" from the URL
    await deleteMonthlyBaseline(month); // remove the month's entry
    result = null;
  } else {
    throw new Error(`Unknown API route: ${method} ${url}`); // nothing matched
  }

  // Wrap in a Response-like object for callers that call .json() on the result.
  return {
    ok: true, // requests here either succeed or throw
    status: 200, // synthetic success status
    json: async () => result, // expose the payload as parsed JSON
  } as unknown as Response;
}

type UnauthorizedBehavior = "returnNull" | "throw"; // legacy option, kept for compatibility

// Builds the query function React Query uses for every useQuery call —
// resolves the queryKey to one of the loaders in queryDispatch above.
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: _unauthorizedBehavior }) => // 401 handling unused: no auth layer
  async ({ queryKey }) => {
    const key = queryKey.join("/"); // rebuild the URL-style key
    const fn = queryDispatch[key]; // look up its loader
    if (!fn) {
      throw new Error(`Unknown query key: ${key}`); // typo-proofing
    }
    return await fn(); // load the data
  };

// The single shared QueryClient — one cache for the whole app.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }), // default loader for all queries
      refetchInterval: false, // no polling by default
      refetchOnWindowFocus: false, // don't refetch when the tab regains focus
      staleTime: Infinity, // data is fresh until a mutation invalidates it
      retry: false, // fail fast — the UI shows the error state
    },
    mutations: {
      retry: false, // same for writes: surface errors immediately
    },
  },
});
