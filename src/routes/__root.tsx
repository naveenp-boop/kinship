import { createRootRoute, HeadContent, Link, Outlet } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
});

function RootLayout() {
  return (
    <AuthProvider>
      <HeadContent />
      <Outlet />
    </AuthProvider>
  );
}

function NotFoundPage() {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center">
      <p className="font-display text-2xl font-bold text-primary">
        Kinship<span className="text-accent">.</span>
      </p>
      <h1 className="mt-6 font-display text-4xl font-bold text-foreground">
        Page not found
      </h1>
      <p className="mt-3 max-w-md text-muted-foreground">
        This thread doesn’t exist or may have been moved.
      </p>
      <Button asChild className="mt-8 rounded-full px-6">
        <Link to="/">Back to Kinship</Link>
      </Button>
    </div>
  );
}
