import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Check,
  Compass,
  Copy,
  Inbox,
  Lock,
  MessageSquare,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PersonAvatar } from "@/components/avatar";
import { NetworkThreadPanel } from "@/components/network-thread-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type {
  ConnectionsPayload,
  DiscoverPersonItem,
  RevealState,
  ThreadMessage,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type NetworkTab = "connections" | "requests" | "discover";

interface NetworkSearch {
  tab?: NetworkTab;
  person?: string;
}

export const Route = createFileRoute("/network")({
  validateSearch: (search: Record<string, unknown>): NetworkSearch => {
    const tab =
      search.tab === "requests" || search.tab === "discover"
        ? search.tab
        : "connections";
    const person = typeof search.person === "string" ? search.person : undefined;
    return { tab, person };
  },
  head: () => ({
    meta: [{ title: "Your Network — Kinship" }],
  }),
  component: NetworkPage,
});

function NetworkPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const activeTab: NetworkTab = search.tab ?? "connections";

  const [data, setData] = React.useState<ConnectionsPayload>({
    accepted: [],
    incoming: [],
    outgoing: [],
  });
  const [loadingData, setLoadingData] = React.useState(true);
  const [selectedConnectionId, setSelectedConnectionId] = React.useState<string | null>(
    null,
  );
  const [connectionFilter, setConnectionFilter] = React.useState("");

  // Discover state
  const [query, setQuery] = React.useState("");
  const [people, setPeople] = React.useState<DiscoverPersonItem[]>([]);
  const [loadingPeople, setLoadingPeople] = React.useState(false);
  const [composingForId, setComposingForId] = React.useState<string | null>(null);
  const [helloDraft, setHelloDraft] = React.useState("");
  const [actionBusyId, setActionBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = React.useState(false);

  const userId = user?.id ?? null;
  const peopleSeqRef = React.useRef(0);

  React.useEffect(() => {
    if (!authLoading && !userId) {
      void navigate({ to: "/auth" });
    }
  }, [authLoading, userId, navigate]);

  const loadConnections = React.useCallback(async () => {
    if (!userId) return;
    try {
      const payload = await apiFetch<ConnectionsPayload>("/api/connections");
      setData(payload);
      setSelectedConnectionId((prev) => {
        if (search.person) {
          const matched = payload.accepted.find(
            (c) => c.person.handle === search.person || c.connectionId === search.person,
          );
          if (matched) return matched.connectionId;
        }
        if (prev && payload.accepted.some((c) => c.connectionId === prev)) {
          return prev;
        }
        if (typeof window !== "undefined" && window.innerWidth < 1024) {
          return null;
        }
        return payload.accepted[0]?.connectionId ?? null;
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not load your network.",
      });
    } finally {
      setLoadingData(false);
    }
  }, [userId, search.person]);

  const loadPeople = React.useCallback(
    async (q: string) => {
      if (!userId) return;
      const seq = ++peopleSeqRef.current;
      setLoadingPeople(true);
      try {
        const res = await apiFetch<{ people: DiscoverPersonItem[] }>(
          `/api/people?q=${encodeURIComponent(q)}`,
        );
        if (seq !== peopleSeqRef.current) return;
        setPeople(res.people);
      } catch (err) {
        if (seq !== peopleSeqRef.current) return;
        setFeedback({
          type: "error",
          text: err instanceof ApiError ? err.message : "Could not search people.",
        });
      } finally {
        if (seq === peopleSeqRef.current) {
          setLoadingPeople(false);
        }
      }
    },
    [userId],
  );

  React.useEffect(() => {
    if (userId) {
      void loadConnections();
    }
  }, [userId, loadConnections]);

  React.useEffect(() => {
    if (!userId || activeTab !== "discover") return;
    const timer = setTimeout(() => {
      void loadPeople(query);
    }, 180);
    return () => clearTimeout(timer);
  }, [userId, activeTab, query, loadPeople]);

  const filteredConnections = React.useMemo(() => {
    const q = connectionFilter.trim().toLowerCase();
    if (!q) return data.accepted;
    return data.accepted.filter((item) => {
      const fields = [
        item.person.anonLabel,
        ...(item.privateNote?.tags ?? []),
        ...(item.person.revealed
          ? [
              item.person.displayName,
              item.person.handle ?? "",
              item.person.headline,
              item.person.location,
            ]
          : []),
      ];
      return fields.join(" ").toLowerCase().includes(q);
    });
  }, [data.accepted, connectionFilter]);

  const selectedConnection = React.useMemo(
    () =>
      data.accepted.find((c) => c.connectionId === selectedConnectionId) ?? null,
    [data.accepted, selectedConnectionId],
  );

  const totalUnread = React.useMemo(
    () => data.accepted.reduce((acc, item) => acc + item.unreadCount, 0),
    [data.accepted],
  );

  async function handleAccept(connectionId: string) {
    setActionBusyId(connectionId);
    setFeedback(null);
    try {
      await apiFetch(`/api/connections/${connectionId}/accept`, {
        method: "POST",
      });
      await loadConnections();
      if (activeTab === "discover") {
        await loadPeople(query);
      }
      setFeedback({ type: "ok", text: "Connection accepted." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not accept request.",
      });
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeleteConnection(connectionId: string) {
    setActionBusyId(connectionId);
    setFeedback(null);
    try {
      await apiFetch(`/api/connections/${connectionId}`, { method: "DELETE" });
      if (selectedConnectionId === connectionId) {
        setSelectedConnectionId(null);
      }
      await loadConnections();
      if (activeTab === "discover") {
        await loadPeople(query);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not update connection.",
      });
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleSendRequest(targetUserId: string) {
    setActionBusyId(targetUserId);
    setFeedback(null);
    try {
      await apiFetch("/api/connections/request", {
        method: "POST",
        body: JSON.stringify({
          targetUserId,
          helloNote: helloDraft.trim(),
        }),
      });
      setComposingForId(null);
      setHelloDraft("");
      await Promise.all([loadConnections(), loadPeople(query)]);
      setFeedback({ type: "ok", text: "Hello sent! They'll see your request privately." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not send request.",
      });
    } finally {
      setActionBusyId(null);
    }
  }

  const handleNoteSaved = React.useCallback(
    (connectionId: string, note: string, tags: string[]) => {
      setData((prev) => ({
        ...prev,
        accepted: prev.accepted.map((item) =>
          item.connectionId === connectionId
            ? {
                ...item,
                privateNote: {
                  note,
                  tags,
                  updatedAt: new Date().toISOString(),
                },
              }
            : item,
        ),
      }));
    },
    [],
  );

  const handleMessageSent = React.useCallback(
    (connectionId: string, message: ThreadMessage) => {
      setData((prev) => ({
        ...prev,
        accepted: prev.accepted.map((item) =>
          item.connectionId === connectionId
            ? {
                ...item,
                lastMessage: {
                  id: message.id,
                  senderId: message.senderId,
                  body: message.body,
                  createdAt: message.createdAt,
                },
              }
            : item,
        ),
      }));
    },
    [],
  );

  const handleMessagesRead = React.useCallback((connectionId: string) => {
    setData((prev) => ({
      ...prev,
      accepted: prev.accepted.map((item) =>
        item.connectionId === connectionId ? { ...item, unreadCount: 0 } : item,
      ),
    }));
  }, []);

  const handleRevealChanged = React.useCallback(
    async (_connectionId: string, revealState: RevealState) => {
      await loadConnections();
      if (revealState.bothRevealed) {
        setFeedback({
          type: "ok",
          text: "Both identities revealed! You can now see each other's full profiles.",
        });
      } else if (revealState.iRevealed) {
        setFeedback({
          type: "ok",
          text: "Reveal offer sent. Both profiles will unlock when they reveal too.",
        });
      } else {
        setFeedback({
          type: "ok",
          text: "Reveal offer cancelled. Your identity remains hidden.",
        });
      }
    },
    [loadConnections],
  );

  async function handleCopyInvite() {
    if (!user) return;
    const inviteUrl = `${window.location.origin}/invite/${user.inviteCode}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setFeedback({
        type: "ok",
        text: `Share your invite link: ${inviteUrl}`,
      });
    }
  }

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-background grid place-items-center text-sm text-muted-foreground">
        Opening your network...
      </div>
    );
  }

  return (
    <AppShell
      activeTab={activeTab}
      incomingCount={data.incoming.length}
      unreadCount={totalUnread}
    >
      {feedback ? (
        <div
          role="status"
          className={cn(
            "mb-6 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            feedback.type === "error"
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-primary/20 bg-secondary text-primary",
          )}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-current cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* TAB 1: CONNECTIONS & THREADS */}
      {activeTab === "connections" ? (
        <div>
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-bold text-foreground">
                Your network
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {loadingData
                  ? "Loading your private network..."
                  : `${data.accepted.length} ${data.accepted.length === 1 ? "connection" : "connections"} — private to you and each person.`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyInvite()}
                className="rounded-full"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-primary" />
                    <span>Invite copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy invite link</span>
                  </>
                )}
              </Button>
              <Button asChild size="sm" className="rounded-full">
                <Link to="/network" search={{ tab: "discover" }}>
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Find people</span>
                </Link>
              </Button>
            </div>
          </div>

          {loadingData ? (
            <div className="rounded-2xl border bg-card p-12 text-center text-sm text-muted-foreground">
              Loading your connections...
            </div>
          ) : data.accepted.length === 0 ? (
            <Card className="p-10 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-secondary text-primary">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-4 font-display text-2xl font-semibold">
                Your network starts quietly
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Find people you already know or want to meet, send a short hello, or
                share your personal invite link.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button asChild className="rounded-full px-6">
                  <Link to="/network" search={{ tab: "discover" }}>
                    Find people
                  </Link>
                </Button>
                {data.incoming.length > 0 ? (
                  <Button asChild variant="outline" className="rounded-full px-6">
                    <Link to="/network" search={{ tab: "requests" }}>
                      View {data.incoming.length} incoming request
                      {data.incoming.length === 1 ? "" : "s"}
                    </Link>
                  </Button>
                ) : null}
              </div>
            </Card>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[340px_1fr] items-start">
              {/* Left connection list */}
              <div
                className={cn(
                  "rounded-2xl border bg-card overflow-hidden",
                  selectedConnection ? "hidden lg:block" : "block",
                )}
              >
                <div className="border-b p-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={connectionFilter}
                      onChange={(e) => setConnectionFilter(e.target.value)}
                      placeholder="Filter connections or tags..."
                      className="pl-9 h-9 bg-background/60"
                    />
                  </div>
                </div>

                <ul className="divide-y max-h-[620px] overflow-y-auto">
                  {filteredConnections.length === 0 ? (
                    <li className="p-6 text-center text-sm text-muted-foreground">
                      No matching connections.
                    </li>
                  ) : (
                    filteredConnections.map((item) => {
                      const isSelected = selectedConnection?.connectionId === item.connectionId;
                      return (
                        <li key={item.connectionId}>
                          <button
                            type="button"
                            onClick={() => setSelectedConnectionId(item.connectionId)}
                            className={cn(
                              "w-full px-4 py-3.5 text-left transition-colors flex items-start gap-3 cursor-pointer",
                              isSelected ? "bg-secondary/75" : "hover:bg-secondary/35",
                            )}
                          >
                            <PersonAvatar
                              name={item.person.displayName}
                              color={item.person.avatarColor}
                              anonymous={!item.person.revealed}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-foreground truncate">
                                  {item.person.revealed
                                    ? item.person.displayName
                                    : item.person.anonLabel}
                                </span>
                                {item.unreadCount > 0 ? (
                                  <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">
                                    {item.unreadCount}
                                  </span>
                                ) : !item.revealState.bothRevealed &&
                                  item.revealState.theyRevealed ? (
                                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                                    Reveal offer
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-xs text-muted-foreground truncate">
                                {item.person.revealed && item.person.handle
                                  ? `@${item.person.handle}${item.person.location ? ` · ${item.person.location}` : ""}`
                                  : "Anonymous thread · Identity hidden"}
                              </p>
                              {item.lastMessage ? (
                                <p className="mt-1 text-xs text-foreground/80 truncate">
                                  {item.lastMessage.senderId === user.id ? "You: " : ""}
                                  {item.lastMessage.body}
                                </p>
                              ) : item.person.revealed && item.person.headline ? (
                                <p className="mt-1 text-xs text-muted-foreground truncate">
                                  {item.person.headline}
                                </p>
                              ) : null}
                            </div>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>

              {/* Right thread & profile detail */}
              <div className={cn(selectedConnection ? "block" : "hidden lg:block")}>
                {selectedConnection ? (
                  <NetworkThreadPanel
                    item={selectedConnection}
                    currentUserId={user.id}
                    onBackMobile={() => setSelectedConnectionId(null)}
                    onNoteSaved={handleNoteSaved}
                    onMessageSent={handleMessageSent}
                    onMessagesRead={handleMessagesRead}
                    onRevealChanged={handleRevealChanged}
                    onDisconnect={handleDeleteConnection}
                  />
                ) : (
                  <div className="rounded-2xl border bg-card p-12 text-center text-muted-foreground">
                    <MessageSquare className="mx-auto h-8 w-8 text-accent/70" />
                    <p className="mt-3 font-display text-lg text-foreground">
                      Select someone from your network
                    </p>
                    <p className="mt-1 text-sm">
                      Open a 1-on-1 thread, view shared contact details, or jot down a private note.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: REQUESTS */}
      {activeTab === "requests" ? (
        <div className="space-y-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-bold text-foreground">
                Requests
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Requests are anonymous and visible only to you and the other person.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-xs font-medium text-primary">
              <ShieldCheck className="h-3.5 w-3.5 text-accent" />
              <span>Private &amp; mutual</span>
            </div>
          </div>

          <section aria-labelledby="incoming-heading" className="space-y-3">
            <h2
              id="incoming-heading"
              className="font-display text-xl font-semibold text-foreground"
            >
              Incoming ({data.incoming.length})
            </h2>

            {data.incoming.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                <Inbox className="mx-auto h-6 w-6 text-muted-foreground/70" />
                <p className="mt-2">No pending incoming requests right now.</p>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {data.incoming.map((req) => (
                  <Card key={req.connectionId}>
                    <CardContent className="p-5 space-y-4">
                      <div className="flex items-start gap-3.5">
                        <PersonAvatar
                          name={req.person.displayName}
                          color={req.person.avatarColor}
                          anonymous
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-lg font-semibold">
                              {req.person.anonLabel}
                            </h3>
                            <Badge variant="outline">Identity hidden</Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Accept to start an anonymous thread. Profiles unlock only if you both reveal later.
                          </p>
                        </div>
                      </div>

                      {req.helloNote ? (
                        <blockquote className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm text-foreground italic">
                          “{req.helloNote}”
                        </blockquote>
                      ) : null}

                      <div className="flex items-center gap-2.5 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          disabled={actionBusyId === req.connectionId}
                          onClick={() => void handleAccept(req.connectionId)}
                          className="rounded-full px-5"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Accept</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actionBusyId === req.connectionId}
                          onClick={() => void handleDeleteConnection(req.connectionId)}
                          className="rounded-full px-4"
                        >
                          Decline
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="outgoing-heading" className="space-y-3">
            <h2
              id="outgoing-heading"
              className="font-display text-xl font-semibold text-foreground"
            >
              Sent ({data.outgoing.length})
            </h2>

            {data.outgoing.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                You haven’t sent any pending requests.{" "}
                <Link
                  to="/network"
                  search={{ tab: "discover" }}
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Find someone to say hello to
                </Link>
                .
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {data.outgoing.map((req) => (
                  <Card key={req.connectionId}>
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <PersonAvatar
                            name={req.person.displayName}
                            color={req.person.avatarColor}
                            anonymous
                            size="md"
                          />
                          <div>
                            <h3 className="font-display text-lg font-semibold">
                              {req.person.anonLabel}
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              Identity hidden until you both connect &amp; reveal
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline">Pending</Badge>
                      </div>

                      {req.helloNote ? (
                        <p className="rounded-xl bg-background px-3.5 py-2 text-xs text-muted-foreground border">
                          Your hello: “{req.helloNote}”
                        </p>
                      ) : null}

                      <div className="pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={actionBusyId === req.connectionId}
                          onClick={() => void handleDeleteConnection(req.connectionId)}
                          className="rounded-full text-muted-foreground"
                        >
                          Withdraw request
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* TAB 3: DISCOVER */}
      {activeTab === "discover" ? (
        <div className="space-y-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="font-display text-3xl font-bold text-foreground">
                Find people
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Everyone starts anonymous. Say hello to chat — profiles unlock only when you both reveal.
              </p>
            </div>

            <div className="relative w-full md:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by codename or unlocked person..."
                className="pl-10 rounded-full bg-card"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border bg-secondary/50 px-5 py-3.5 text-sm">
            <div className="flex items-center gap-2 text-primary">
              <Lock className="h-4 w-4 text-accent shrink-0" />
              <span>
                Want to connect privately without appearing in search? Share your
                personal invite link.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleCopyInvite()}
              className="rounded-full shrink-0 bg-card"
            >
              {copiedInvite ? "Copied link!" : "Copy my invite link"}
            </Button>
          </div>

          {loadingPeople ? (
            <div className="rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground">
              Looking around...
            </div>
          ) : people.length === 0 ? (
            <Card className="p-10 text-center text-muted-foreground">
              <Compass className="mx-auto h-7 w-7 text-muted-foreground/70" />
              <p className="mt-3 font-display text-lg text-foreground">No one matched</p>
              <p className="mt-1 text-sm">
                Try clearing the filter to browse available anonymous members.
              </p>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {people.map(({ person, relationship }) => {
                const isComposing = composingForId === person.id;

                return (
                  <Card key={person.id} className="flex flex-col justify-between">
                    <CardContent className="p-6 space-y-4">
                      <div className="flex items-start gap-3.5">
                        <PersonAvatar
                          name={person.displayName}
                          color={person.avatarColor}
                          anonymous={!person.revealed}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h2 className="font-display text-xl font-semibold text-foreground">
                                {person.revealed ? person.displayName : person.anonLabel}
                              </h2>
                              <p className="text-xs text-muted-foreground">
                                {person.revealed && person.handle
                                  ? `@${person.handle}${person.location ? ` · ${person.location}` : ""}`
                                  : "Identity hidden until mutual reveal"}
                              </p>
                            </div>

                            {relationship.status === "accepted" ? (
                              <Badge variant="default">Connected</Badge>
                            ) : relationship.status === "outgoing_pending" ? (
                              <Badge variant="outline">Request sent</Badge>
                            ) : relationship.status === "incoming_pending" ? (
                              <Badge variant="accent">Wants to connect</Badge>
                            ) : null}
                          </div>

                          {person.revealed ? (
                            <>
                              {person.headline ? (
                                <p className="mt-2 text-sm font-medium text-foreground/90">
                                  {person.headline}
                                </p>
                              ) : null}
                              {person.bio ? (
                                <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
                                  {person.bio}
                                </p>
                              ) : null}
                            </>
                          ) : (
                            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                              Anonymous member. Send a hello to start a private chat — you both decide later if and when to unlock profiles.
                            </p>
                          )}
                        </div>
                      </div>

                      {person.revealed && person.interests.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {person.interests.map((interest) => (
                            <Badge key={interest} variant="secondary">
                              {interest}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      {isComposing ? (
                        <div className="space-y-2.5 rounded-xl border bg-background/70 p-3.5">
                          <label
                            htmlFor={`hello-${person.id}`}
                            className="block text-xs font-medium text-primary"
                          >
                            Add an anonymous hello (optional)
                          </label>
                          <Textarea
                            id={`hello-${person.id}`}
                            value={helloDraft}
                            onChange={(e) => setHelloDraft(e.target.value)}
                            placeholder={`Say hello to ${person.anonLabel} without sharing who you are yet...`}
                            className="min-h-[72px] bg-card"
                            maxLength={280}
                          />
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={actionBusyId === person.id}
                              onClick={() => void handleSendRequest(person.id)}
                              className="rounded-full px-4"
                            >
                              {actionBusyId === person.id ? "Sending..." : "Send hello"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setComposingForId(null);
                                setHelloDraft("");
                              }}
                              className="rounded-full"
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-1 flex items-center gap-2">
                          {relationship.status === "none" ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setComposingForId(person.id);
                                setHelloDraft("");
                              }}
                              className="rounded-full px-4"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>Say hello</span>
                            </Button>
                          ) : relationship.status === "accepted" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setSelectedConnectionId(relationship.connectionId);
                                void navigate({
                                  to: "/network",
                                  search: {
                                    tab: "connections",
                                    person: relationship.connectionId,
                                  },
                                });
                              }}
                              className="rounded-full px-4"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span>Open thread</span>
                            </Button>
                          ) : relationship.status === "incoming_pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={actionBusyId === relationship.connectionId}
                              onClick={() => void handleAccept(relationship.connectionId)}
                              className="rounded-full px-4"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Accept request</span>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={actionBusyId === relationship.connectionId}
                              onClick={() =>
                                void handleDeleteConnection(relationship.connectionId)
                              }
                              className="rounded-full text-muted-foreground"
                            >
                              Withdraw request
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </AppShell>
  );
}
