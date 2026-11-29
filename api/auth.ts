// ─────────────────────────────────────────────────────────────────────────────
// Vercel Serverless Function — validates the site password server-side
// so the actual password never appears in the client JS bundle.
// Only used on *.vercel.app; bet-ledger.pplx.app has no password gate.
// ─────────────────────────────────────────────────────────────────────────────

import crypto from "node:crypto"; // cryptographic randomness for session tokens

const SITE_PASSWORD = process.env.SITE_PASSWORD; // the gate password — set as a Vercel environment variable, never committed
const validTokens = new Set<string>(); // issued session tokens (per warm instance)

// Minimal request/response shapes for the Vercel serverless runtime
// (typed locally so the build passes strict noImplicitAny checks).
interface AuthRequest {
  method?: string; // HTTP verb
  body?: { password?: string }; // parsed JSON body
}
interface AuthResponse {
  status(code: number): AuthResponse; // chainable status setter
  json(payload: unknown): void; // send a JSON response
}

// POST /api/auth { password } -> { token } on success, 401 otherwise.
export default function handler(req: AuthRequest, res: AuthResponse) {
  // Only POST is meaningful — reject anything else upfront.
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  const { password } = req.body ?? {}; // extract the submitted password

  // Correct password -> mint a random 24-byte token and remember it.
  if (SITE_PASSWORD && password === SITE_PASSWORD) { // an unset env var locks the gate rather than opening it
    const token = crypto.randomBytes(24).toString("hex"); // unguessable session token
    validTokens.add(token); // the client will echo this back to prove itself
    return res.status(200).json({ token });
  }

  // Wrong (or missing) password.
  return res.status(401).json({ message: "Incorrect password" });
}
