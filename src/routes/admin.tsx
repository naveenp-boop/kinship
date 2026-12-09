import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  Unlock,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PersonAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AdminOverviewPayload, AdminUserItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin — Kinship" }],
  }),
  component: AdminPage,
});

function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [overview, setOverview] = React.useState<AdminOverviewPayload | null>(null);
  const [loadingData, setLoadingData] = React.useState(true);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [busyUserId, setBusyUserId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [pruning, setPruning] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (authLoading) return;
    if (!user) {
      void navigate({ to: "/auth" });
      return;
    }
    if (!user.isAdmin) {
      void navigate({ to: "/network", search: { tab: "connections" } });
    }
  }, [authLoading, user, navigate]);

  const loadOverview = React.useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoadingData(true);
    try {
      const data = await apiFetch<AdminOverviewPayload>("/api/admin/overview");
      setOverview(data);
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not load admin overview.",
      });
    } finally {
      setLoadingData(false);
    }
  }, [user?.isAdmin]);

  React.useEffect(() => {
    if (user?.isAdmin) {
      void loadOverview();
    }
  }, [user?.isAdmin, loadOverview]);

  const filteredUsers = React.useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return overview.users;
    return overview.users.filter((u) =>
      [u.displayName, u.handle, u.anonLabel, u.email]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [overview, searchQuery]);

  async function updateMember(
    member: AdminUserItem,
    patch: { isAdmin?: boolean; isSuspended?: boolean; discoverable?: boolean },
    successText: string,
  ) {
    setBusyUserId(member.id);
    setStatusMessage(null);
    try {
      await apiFetch(`/api/admin/users/${member.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await loadOverview();
      setStatusMessage({ type: "ok", text: successText });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not update user.",
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function deleteMember(member: AdminUserItem) {
    setBusyUserId(member.id);
    setStatusMessage(null);
    try {
      await apiFetch(`/api/admin/users/${member.id}`, { method: "DELETE" });
      setConfirmDeleteId(null);
      await loadOverview();
      setStatusMessage({
        type: "ok",
        text: `Removed @${member.handle}.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not delete user.",
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handlePruneSessions() {
    setPruning(true);
    setStatusMessage(null);
    try {
      const res = await apiFetch<{ pruned: number }>("/api/admin/sessions/prune", {
        method: "POST",
      });
      await loadOverview();
      setStatusMessage({
        type: "ok",
        text: `Cleared ${res.pruned} expired session${res.pruned === 1 ? "" : "s"}.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not prune sessions.",
      });
    } finally {
      setPruning(false);
    }
  }

  if (authLoading || !user || !user.isAdmin) {
    return (
      <div className="min-h-screen bg-background grid place-items-center text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  const stats = overview?.stats;

  return (
    <AppShell activeTab="admin">
      <div className="space-y-8">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
              <Shield className="h-3.5 w-3.5 text-accent" />
              <span>Admin panel</span>
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold text-foreground">
              Network overview
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Simple account management and aggregate metrics. Private chats and notes stay hidden.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pruning}
              onClick={() => void handlePruneSessions()}
              className="rounded-full"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", pruning && "animate-spin")} />
              <span>{pruning ? "Cleaning..." : "Prune expired sessions"}</span>
            </Button>
          </div>
        </div>

        {statusMessage ? (
          <div
            role="status"
            className={cn(
              "rounded-xl border px-4 py-3 text-sm",
              statusMessage.type === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-primary/20 bg-secondary text-primary",
            )}
          >
            {statusMessage.text}
          </div>
        ) : null}

        {/* Stat Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Members</span>
                <Users className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-foreground">
                {stats?.totalUsers ?? "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats ? `${stats.suspendedUsers} suspended · ${stats.activeSessions} active sessions` : "Loading..."}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Connections</span>
                <CheckCircle2 className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-foreground">
                {stats?.acceptedConnections ?? "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats ? `${stats.pendingConnections} pending requests` : "Loading..."}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Revealed pairs</span>
                <Unlock className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-foreground">
                {stats?.revealedConnections ?? "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats
                  ? `${Math.max(0, stats.acceptedConnections - stats.revealedConnections)} still anonymous`
                  : "Loading..."}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Private messages</span>
                <MessageSquare className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-foreground">
                {stats?.totalMessages ?? "—"}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" />
                <span>Count only · contents private</span>
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Member Directory */}
        <Card>
          <CardContent className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-foreground">
                  Accounts
                </h2>
                <p className="text-xs text-muted-foreground">
                  Manage discovery visibility, account suspension, or admin access.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by name, @handle, or email..."
                  className="pl-10 rounded-full bg-background/60 h-9"
                />
              </div>
            </div>

            {loadingData ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Loading members...
              </p>
            ) : filteredUsers.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No accounts matched your filter.
              </p>
            ) : (
              <ul className="divide-y">
                {filteredUsers.map((member) => {
                  const isSelf = member.id === user.id;
                  const busy = busyUserId === member.id;
                  const confirmingDelete = confirmDeleteId === member.id;

                  return (
                    <li
                      key={member.id}
                      className="py-4 first:pt-1 last:pb-1 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <PersonAvatar
                          name={member.displayName}
                          color={member.avatarColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground truncate">
                              {member.displayName}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              @{member.handle}
                            </span>
                            {member.isAdmin ? <Badge variant="default">Admin</Badge> : null}
                            {member.isSuspended ? (
                              <Badge
                                variant="outline"
                                className="border-destructive/40 text-destructive"
                              >
                                Suspended
                              </Badge>
                            ) : null}
                            {!member.discoverable ? (
                              <Badge variant="outline">Hidden</Badge>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground truncate">
                            {member.email} · Codename: {member.anonLabel}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void updateMember(
                              member,
                              { discoverable: !member.discoverable },
                              member.discoverable
                                ? `Hid @${member.handle} from Discover.`
                                : `Made @${member.handle} visible in Discover.`,
                            )
                          }
                          className="rounded-full text-xs h-8"
                        >
                          {member.discoverable ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              <span>Hide</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              <span>Show</span>
                            </>
                          )}
                        </Button>

                        {!isSelf ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant={member.isSuspended ? "secondary" : "outline"}
                              disabled={busy}
                              onClick={() =>
                                void updateMember(
                                  member,
                                  { isSuspended: !member.isSuspended },
                                  member.isSuspended
                                    ? `Restored @${member.handle}.`
                                    : `Suspended @${member.handle}.`,
                                )
                              }
                              className="rounded-full text-xs h-8"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>{member.isSuspended ? "Restore" : "Suspend"}</span>
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void updateMember(
                                  member,
                                  { isAdmin: !member.isAdmin },
                                  member.isAdmin
                                    ? `Removed admin access from @${member.handle}.`
                                    : `Granted admin access to @${member.handle}.`,
                                )
                              }
                              className="rounded-full text-xs h-8"
                            >
                              {member.isAdmin ? (
                                <>
                                  <ShieldOff className="h-3.5 w-3.5" />
                                  <span>Remove admin</span>
                                </>
                              ) : (
                                <>
                                  <Shield className="h-3.5 w-3.5" />
                                  <span>Make admin</span>
                                </>
                              )}
                            </Button>

                            {!confirmingDelete ? (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(member.id)}
                                aria-label={`Delete @${member.handle}`}
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            ) : (
                              <div className="flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5">
                                <span className="text-xs text-destructive px-1">Delete?</span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  disabled={busy}
                                  onClick={() => void deleteMember(member)}
                                  className="h-6 rounded-full px-2.5 text-xs"
                                >
                                  Yes
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-6 rounded-full px-2 text-xs"
                                >
                                  No
                                </Button>
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="px-2 text-xs text-muted-foreground">You</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
