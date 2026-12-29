// Root component — wires up all the app-level providers and routes.
import { Switch, Route, Router } from "wouter"; // tiny hash-router
import { useHashLocation } from "wouter/use-hash-location"; // works on static hosts (no server rewrites needed)
import { queryClient } from "./lib/queryClient"; // shared React Query cache
import { QueryClientProvider } from "@tanstack/react-query"; // server-state provider
import { Toaster } from "@/components/ui/toaster"; // toast notifications (top-level so any component can fire one)
import NotFound from "@/pages/not-found"; // 404 fallback page
import Dashboard from "@/pages/dashboard"; // the single real page of the app
import { ThemeProvider } from "@/components/theme-provider"; // light/dark theme context
import { PasswordGate } from "@/components/password-gate"; // password wall, only active on *.vercel.app

// Route table — the dashboard lives at "/", everything else 404s.
function AppRouter() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} /> {/* main ledger view */}
      <Route component={NotFound} /> {/* catch-all 404 */}
    </Switch>
  );
}

// The provider stack, outside-in:
// QueryClient (data cache) > Theme (colors) > Toaster (alerts)
// > PasswordGate (Vercel-only gate) > Router (hash routing).
function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <Toaster />
        <PasswordGate>
          <Router hook={useHashLocation}>
            <AppRouter />
          </Router>
        </PasswordGate>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
