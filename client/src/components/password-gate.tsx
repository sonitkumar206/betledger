// Password gate — wraps the app so *vercel.app deployments ask for a password
// before rendering. The check happens server-side (api/auth.ts) so the real
// password never ships in the client bundle.
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button"; // unlock button
import { Input } from "@/components/ui/input"; // password field
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"; // gate card
import { Lock } from "lucide-react"; // padlock icon

// Only show the password gate on Vercel deployments. The pplx.app version
// remains open per the user's standing instruction (no login on production).
const isVercelHost = typeof window !== "undefined" && window.location.hostname.includes("vercel.app");

// In-memory session token — not persisted, so a refresh re-prompts.
let sessionToken: string | null = null;

export function PasswordGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(sessionToken !== null); // already unlocked this session?
  const [password, setPassword] = useState(""); // current input value
  const [error, setError] = useState(""); // validation error text
  const [isSubmitting, setIsSubmitting] = useState(false); // request in flight

  // Submit the entered password to the serverless function for verification.
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); // don't actually navigate/submit the form
    setError(""); // clear any previous error
    setIsSubmitting(true); // disable the button while checking
    try {
      // POST to the Vercel serverless function that validates the password.
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        // Pull the server's message when present, otherwise a generic one.
        const data = await res.json().catch(() => ({ message: "Incorrect password" }));
        throw new Error(data.message ?? "Incorrect password");
      }
      const { token } = await res.json(); // correct password -> session token
      sessionToken = token; // remember it for this page session
      setUnlocked(true); // render the app
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed"); // show why it failed
    } finally {
      setIsSubmitting(false); // re-enable the button
    }
  }

  // No gate on non-Vercel hosts (pplx.app stays open) or once unlocked.
  if (!isVercelHost || unlocked) {
    return <>{children}</>; // render the app untouched
  }

  // The locked screen — a centred card asking for the password.
  return (
    <div className="h-dvh flex items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm border-card-border">
        <CardHeader className="items-center text-center gap-2">
          {/* Padlock icon chip. */}
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Lock className="h-5 w-5" />
          </span>
          <CardTitle>Protected site</CardTitle>
          <CardDescription>This is a private instance. Enter the password to continue.</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Password form — submits to the handler above. */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <Input
              type="password" // mask the characters
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)} // keep input in state
              autoFocus // cursor ready to type
              data-testid="input-vercel-password"
            />
            {/* Error message under the field when the password was wrong. */}
            {error && (
              <span className="text-sm text-destructive" data-testid="text-vercel-password-error">
                {error}
              </span>
            )}
            <Button type="submit" disabled={isSubmitting} data-testid="button-vercel-unlock">
              {isSubmitting ? "Checking..." : "Unlock"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
