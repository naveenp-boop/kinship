import { Link, useNavigate } from "@tanstack/react-router";
import { Compass, Inbox, LogOut, Settings, ShieldCheck, Users } from "lucide-react";
import type * as React from "react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./avatar";
import { Button } from "./ui/button";

interface AppShellProps {
  children: React.ReactNode;
  activeTab?: "connections" | "requests" | "discover" | "settings" | "admin";
  incomingCount?: number;
  unreadCount?: number;
}

export function AppShell({
  children,
  activeTab,
  incomingCount = 0,
  unreadCount = 0,
}: AppShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    await navigate({ to: "/" });
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className="font-display text-2xl font-bold text-primary tracking-tight"
            >
              Kinship<span className="text-accent">.</span>
            </Link>

            {user ? (
              <nav aria-label="Workspace navigation" className="hidden md:flex items-center gap-1">
                <Link
                  to="/network"
                  search={{ tab: "connections" }}
                  className={cn(
                    "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "connections"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary hover:text-primary",
                  )}
                >
                  <Users className="h-4 w-4" />
                  <span>Network</span>
                  {unreadCount > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.2 text-[11px] font-semibold",
                        activeTab === "connections"
                          ? "bg-accent text-accent-foreground"
                          : "bg-accent/15 text-accent",
                      )}
                    >
                      {unreadCount}
                    </span>
                  )}
                </Link>

                <Link
                  to="/network"
                  search={{ tab: "requests" }}
                  className={cn(
                    "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "requests"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary hover:text-primary",
                  )}
                >
                  <Inbox className="h-4 w-4" />
                  <span>Requests</span>
                  {incomingCount > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.2 text-[11px] font-semibold",
                        activeTab === "requests"
                          ? "bg-accent text-accent-foreground"
                          : "bg-accent text-accent-foreground",
                      )}
                    >
                      {incomingCount}
                    </span>
                  )}
                </Link>

                <Link
                  to="/network"
                  search={{ tab: "discover" }}
                  className={cn(
                    "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "discover"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary hover:text-primary",
                  )}
                >
                  <Compass className="h-4 w-4" />
                  <span>Find people</span>
                </Link>

                {user.isAdmin ? (
                  <Link
                    to="/admin"
                    className={cn(
                      "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                      activeTab === "admin"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-secondary hover:text-primary",
                    )}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Admin</span>
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </div>

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/settings"
                className={cn(
                  "flex items-center gap-2.5 rounded-full py-1 pl-1.5 pr-3 text-sm transition-colors",
                  activeTab === "settings"
                    ? "bg-secondary text-primary font-medium"
                    : "hover:bg-secondary/70",
                )}
              >
                <PersonAvatar
                  name={user.displayName}
                  color={user.avatarColor}
                  size="sm"
                />
                <div className="hidden md:flex flex-col leading-tight text-left">
                  <span className="font-medium text-foreground">{user.displayName}</span>
                  <span className="text-xs text-muted-foreground">@{user.handle}</span>
                </div>
                <Settings className="h-4 w-4 text-muted-foreground md:ml-1" />
              </Link>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden md:inline">Sign out</span>
              </Button>
            </div>
          ) : (
            <Button asChild variant="ghost">
              <Link to="/auth">Sign in</Link>
            </Button>
          )}
        </div>

        {user ? (
          <nav
            aria-label="Mobile workspace navigation"
            className="flex md:hidden items-center justify-around border-t bg-background px-2 py-1.5"
          >
            <Link
              to="/network"
              search={{ tab: "connections" }}
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium",
                activeTab === "connections"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Network</span>
              {unreadCount > 0 && <span className="text-accent font-bold">({unreadCount})</span>}
            </Link>
            <Link
              to="/network"
              search={{ tab: "requests" }}
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium",
                activeTab === "requests"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Requests</span>
              {incomingCount > 0 && (
                <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-foreground">
                  {incomingCount}
                </span>
              )}
            </Link>
            <Link
              to="/network"
              search={{ tab: "discover" }}
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium",
                activeTab === "discover"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Find</span>
            </Link>
            {user.isAdmin ? (
              <Link
                to="/admin"
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium",
                  activeTab === "admin"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground",
                )}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Admin</span>
              </Link>
            ) : null}
          </nav>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
