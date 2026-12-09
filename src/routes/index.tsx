import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, Users, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kinship — Build your network" },
      {
        name: "description",
        content:
          "Connect with people you meet and grow a network that's truly yours. Private by design.",
      },
      { property: "og:title", content: "Kinship — Build your network" },
      {
        property: "og:description",
        content:
          "Connect with people and grow a network that's private by design.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { user, loading } = useAuth();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-display text-2xl font-bold text-primary">
          Kinship<span className="text-accent">.</span>
        </Link>
        {!loading && user ? (
          <Button asChild variant="secondary" className="rounded-full px-5">
            <Link to="/network" search={{ tab: "connections" }}>
              Open network
            </Link>
          </Button>
        ) : (
          <Button asChild variant="ghost">
            <Link to="/auth">Sign in</Link>
          </Button>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24 pt-12">
        <div className="grid items-center gap-16 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="mb-5 inline-block rounded-full bg-secondary px-4 py-1.5 text-sm font-medium text-primary">
              Private by design
            </p>
            <h1 className="font-display text-5xl font-bold leading-[1.05] text-foreground md:text-7xl">
              Your people,
              <br />
              <em className="text-accent not-italic">one thread</em> at a time.
            </h1>
            <p className="mt-6 max-w-lg text-lg text-muted-foreground">
              Kinship is a quiet place to find people, send a hello, and grow a
              network that only you and your connections can see.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              {!loading && user ? (
                <Button asChild size="lg" className="rounded-full px-8">
                  <Link to="/network" search={{ tab: "connections" }}>
                    <span>Go to your network</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg" className="rounded-full px-8">
                    <Link to="/auth" search={{ mode: "register" }}>
                      Start your network
                    </Link>
                  </Button>
                  <Button
                    asChild
                    size="lg"
                    variant="outline"
                    className="rounded-full px-7"
                  >
                    <Link to="/auth">Sign in</Link>
                  </Button>
                </>
              )}
            </div>
          </div>

          <div
            className="relative mx-auto aspect-square w-full max-w-sm"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 384 384"
              className="pointer-events-none absolute inset-0 h-full w-full text-border"
              fill="none"
            >
              <circle
                cx="192"
                cy="192"
                r="142"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeDasharray="4 6"
              />
              <line
                x1="192"
                y1="192"
                x2="72"
                y2="40"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="5 5"
              />
              <line
                x1="192"
                y1="192"
                x2="344"
                y2="104"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="5 5"
              />
              <line
                x1="192"
                y1="192"
                x2="40"
                y2="320"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="5 5"
              />
              <line
                x1="192"
                y1="192"
                x2="304"
                y2="344"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="5 5"
              />
            </svg>
            {[
              ["Ava", "top-0 left-8"],
              ["Leo", "top-16 right-0"],
              ["Mia", "bottom-6 left-0"],
              ["Raj", "bottom-0 right-10"],
            ].map(([n, pos]) => (
              <div
                key={n}
                className={`absolute ${pos} grid h-20 w-20 place-items-center rounded-full bg-card font-display text-xl font-semibold text-primary shadow-lg ring-4 ring-secondary`}
              >
                {n}
              </div>
            ))}
            <div className="absolute inset-0 m-auto grid h-28 w-28 place-items-center rounded-full bg-primary font-display text-2xl font-bold text-primary-foreground shadow-xl">
              You
            </div>
          </div>
        </div>

        <div className="mt-28 grid gap-6 md:grid-cols-3">
          {[
            [
              Users,
              "Connect simply",
              "Find someone, send a request, done. No noise, no feeds.",
            ],
            [
              ShieldCheck,
              "Private connections",
              "Only you and the other person can see your requests and connections.",
            ],
            [
              Sparkles,
              "Made to feel calm",
              "A clean space focused on people, not endless scrolling.",
            ],
          ].map(([Icon, t, d]) => {
            const I = Icon as typeof Users;
            return (
              <div key={t as string} className="rounded-2xl border bg-card p-7">
                <I className="h-6 w-6 text-accent" />
                <h2 className="mt-4 font-display text-xl font-semibold">
                  {t as string}
                </h2>
                <p className="mt-2 text-muted-foreground">{d as string}</p>
              </div>
            );
          })}
        </div>
      </main>

      <footer className="border-t py-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 text-xs text-muted-foreground">
          <span>
            <strong className="font-display text-sm text-primary">
              Kinship<span className="text-accent">.</span>
            </strong>{" "}
            — Private by design.
          </span>
          <span>No feeds. No algorithms. Only your connections.</span>
        </div>
      </footer>
    </div>
  );
}
