import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Lock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { SelfProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

interface AuthSearch {
  mode?: "login" | "register";
  redirect?: string;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode: search.mode === "register" ? "register" : "login",
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
  head: () => ({
    meta: [{ title: "Sign in — Kinship" }],
  }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user, demoEnabled, setUser } = useAuth();

  const [mode, setMode] = React.useState<"login" | "register">(
    search.mode === "register" ? "register" : "login",
  );
  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [handle, setHandle] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [headline, setHeadline] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const redirectingRef = React.useRef(false);

  const goToDestination = React.useCallback(async () => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    if (
      search.redirect &&
      search.redirect.startsWith("/") &&
      !search.redirect.startsWith("//") &&
      !search.redirect.startsWith("/auth")
    ) {
      await navigate({ to: search.redirect as "/network" });
      return;
    }
    await navigate({ to: "/network", search: { tab: "connections" } });
  }, [navigate, search.redirect]);

  React.useEffect(() => {
    if (user) {
      void goToDestination();
    }
  }, [user, goToDestination]);

  React.useEffect(() => {
    if (search.mode === "register") {
      setMode("register");
    }
  }, [search.mode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === "login") {
        const res = await apiFetch<{ user: SelfProfile }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier, password }),
        });
        setUser(res.user);
      } else {
        const res = await apiFetch<{ user: SelfProfile }>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            displayName,
            handle,
            email,
            password,
            headline,
            location,
          }),
        });
        setUser(res.user);
      }
      await goToDestination();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not complete request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function loginDemo(demoHandle: string) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: SelfProfile }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: demoHandle,
          password: "kinship-demo-123",
        }),
      });
      setUser(res.user);
      await goToDestination();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Demo sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-display text-2xl font-bold text-primary">
          Kinship<span className="text-accent">.</span>
        </Link>
        <Button asChild variant="ghost" size="sm">
          <Link to="/">
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </Link>
        </Button>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pb-16">
        <Card className="shadow-sm">
          <CardHeader className="pb-4">
            <div className="mb-3 inline-flex rounded-full bg-secondary p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={cn(
                  "flex-1 rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  mode === "login"
                    ? "bg-card text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={cn(
                  "flex-1 rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  mode === "register"
                    ? "bg-card text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Create account
              </button>
            </div>

            <CardTitle className="text-2xl">
              {mode === "login" ? "Welcome back" : "Start your quiet network"}
            </CardTitle>
            <CardDescription>
              {mode === "login"
                ? "Sign in with your email or @handle."
                : "Your connections and requests stay strictly between you and the people you connect with."}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "login" ? (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="identifier" className="text-sm font-medium">
                      Email or @handle
                    </label>
                    <Input
                      id="identifier"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="ava or ava@kinship.example"
                      autoComplete="username"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="login-password" className="text-sm font-medium">
                      Password
                    </label>
                    <Input
                      id="login-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="displayName" className="text-sm font-medium">
                        Full name
                      </label>
                      <Input
                        id="displayName"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex Rivera"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="handle" className="text-sm font-medium">
                        Handle
                      </label>
                      <Input
                        id="handle"
                        value={handle}
                        onChange={(e) =>
                          setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""))
                        }
                        placeholder="alex"
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="email" className="text-sm font-medium">
                      Email
                    </label>
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="alex@example.com"
                      autoComplete="email"
                      required
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="headline" className="text-sm font-medium">
                        What you do <span className="text-muted-foreground">(optional)</span>
                      </label>
                      <Input
                        id="headline"
                        value={headline}
                        onChange={(e) => setHeadline(e.target.value)}
                        placeholder="Designer, writer..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="location" className="text-sm font-medium">
                        City <span className="text-muted-foreground">(optional)</span>
                      </label>
                      <Input
                        id="location"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="Portland, OR"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="register-password" className="text-sm font-medium">
                      Password
                    </label>
                    <Input
                      id="register-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </div>
                </>
              )}

              {error ? (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                >
                  {error}
                </div>
              ) : null}

              <Button type="submit" className="w-full rounded-full" size="lg" disabled={submitting}>
                {submitting
                  ? "Please wait..."
                  : mode === "login"
                    ? "Sign in"
                    : "Create account"}
              </Button>
            </form>

            {demoEnabled ? (
              <div className="mt-6 border-t pt-5">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  <span>Try a seeded demo profile</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Sign in instantly as Ava (with existing threads &amp; requests) or explore as Leo, Mia, or Raj.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {["ava", "leo", "mia", "raj"].map((demoHandle) => (
                    <Button
                      key={demoHandle}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void loginDemo(demoHandle)}
                      className="rounded-full"
                    >
                      @{demoHandle}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}

            <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" />
              <span>Private by design — your network is never public.</span>
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
