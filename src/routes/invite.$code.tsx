import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, MapPin, MessageSquare, UserPlus } from "lucide-react";
import { PersonAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { PublicProfile, RelationshipState } from "@/lib/types";

interface InviteLookupPayload {
  person: PublicProfile;
  isSelf: boolean;
  relationship: RelationshipState | null;
}

export const Route = createFileRoute("/invite/$code")({
  head: () => ({
    meta: [{ title: "Connect on Kinship" }],
  }),
  component: InvitePage,
});

function InvitePage() {
  const { code } = Route.useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [invite, setInvite] = React.useState<InviteLookupPayload | null>(null);
  const [loadingInvite, setLoadingInvite] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [helloNote, setHelloNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const loadInvite = React.useCallback(async () => {
    setLoadingInvite(true);
    setError(null);
    try {
      const data = await apiFetch<InviteLookupPayload>(
        `/api/invite/${encodeURIComponent(code)}`,
      );
      setInvite(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "This invite link is unavailable.",
      );
    } finally {
      setLoadingInvite(false);
    }
  }, [code]);

  React.useEffect(() => {
    if (!authLoading) {
      void loadInvite();
    }
  }, [authLoading, loadInvite]);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch("/api/connections/request", {
        method: "POST",
        body: JSON.stringify({
          inviteCode: code,
          helloNote: helloNote.trim(),
        }),
      });
      await loadInvite();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAccept(connectionId: string) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/api/connections/${connectionId}/accept`, { method: "POST" });
      await loadInvite();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not accept request.");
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
          <Link to={user ? "/network" : "/"} search={user ? { tab: "connections" } : undefined}>
            <ArrowLeft className="h-4 w-4" />
            <span>{user ? "Your network" : "Home"}</span>
          </Link>
        </Button>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6 pb-20">
        {loadingInvite ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            Opening invite...
          </Card>
        ) : error && !invite ? (
          <Card className="p-10 text-center space-y-4">
            <h1 className="font-display text-2xl font-semibold">Invite unavailable</h1>
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button asChild className="rounded-full">
              <Link to="/">Back to Kinship</Link>
            </Button>
          </Card>
        ) : invite ? (
          <Card className="shadow-sm">
            <CardContent className="p-7 space-y-6">
              <div className="flex items-start gap-4">
                <PersonAvatar
                  name={invite.person.displayName}
                  color={invite.person.avatarColor}
                  anonymous={!invite.person.revealed}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-accent uppercase tracking-wide">
                    Private invite
                  </p>
                  <h1 className="mt-0.5 font-display text-2xl font-bold text-foreground">
                    {invite.person.revealed ? invite.person.displayName : invite.person.anonLabel}
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    {invite.person.revealed && invite.person.handle ? (
                      <>
                        @{invite.person.handle}
                        {invite.person.location ? (
                          <span className="inline-flex items-center gap-1 ml-2">
                            <MapPin className="h-3.5 w-3.5" />
                            {invite.person.location}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      "Identity stays hidden until you both reveal in chat"
                    )}
                  </p>
                </div>
              </div>

              {invite.person.revealed ? (
                <>
                  {invite.person.headline ? (
                    <p className="font-medium text-foreground">{invite.person.headline}</p>
                  ) : null}
                  {invite.person.bio ? (
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {invite.person.bio}
                    </p>
                  ) : null}

                  {invite.person.interests.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {invite.person.interests.map((item) => (
                        <Badge key={item} variant="secondary">
                          {item}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}

              {error ? (
                <div className="rounded-lg bg-destructive/10 px-3.5 py-2 text-sm text-destructive">
                  {error}
                </div>
              ) : null}

              {!user ? (
                <div className="rounded-2xl border bg-background/70 p-5 space-y-3 text-center">
                  <p className="text-sm text-muted-foreground">
                    Sign in or create a Kinship account to connect anonymously with{" "}
                    <strong className="text-foreground">
                      {invite.person.revealed ? invite.person.displayName : invite.person.anonLabel}
                    </strong>
                    .
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5">
                    <Button asChild className="rounded-full px-6">
                      <Link
                        to="/auth"
                        search={{ mode: "register", redirect: `/invite/${code}` }}
                      >
                        Create account
                      </Link>
                    </Button>
                    <Button asChild variant="outline" className="rounded-full px-5">
                      <Link
                        to="/auth"
                        search={{ mode: "login", redirect: `/invite/${code}` }}
                      >
                        Sign in
                      </Link>
                    </Button>
                  </div>
                </div>
              ) : invite.isSelf ? (
                <div className="rounded-xl bg-secondary p-4 text-sm text-primary">
                  This is your own personal invite link. Share it with people you’d like in your network.
                </div>
              ) : invite.relationship?.status === "accepted" ? (
                <Button
                  type="button"
                  className="w-full rounded-full"
                  onClick={() =>
                    void navigate({
                      to: "/network",
                      search: {
                        tab: "connections",
                        person: invite.relationship?.status === "accepted"
                          ? invite.relationship.connectionId
                          : undefined,
                      },
                    })
                  }
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>
                    Open thread with{" "}
                    {invite.person.revealed ? invite.person.displayName : invite.person.anonLabel}
                  </span>
                </Button>
              ) : invite.relationship?.status === "outgoing_pending" ? (
                <div className="rounded-xl border bg-background px-4 py-3 text-sm text-muted-foreground text-center">
                  Your hello request is pending. Only the two of you can see it.
                </div>
              ) : invite.relationship?.status === "incoming_pending" ? (
                <Button
                  type="button"
                  className="w-full rounded-full"
                  disabled={submitting}
                  onClick={() =>
                    invite.relationship?.status === "incoming_pending" &&
                    void handleAccept(invite.relationship.connectionId)
                  }
                >
                  <Check className="h-4 w-4" />
                  <span>Accept {invite.person.anonLabel}'s request</span>
                </Button>
              ) : (
                <form onSubmit={handleConnect} className="space-y-3 border-t pt-5">
                  <label htmlFor="invite-hello" className="block text-sm font-medium">
                    Send an anonymous hello note <span className="text-muted-foreground">(optional)</span>
                  </label>
                  <Textarea
                    id="invite-hello"
                    value={helloNote}
                    onChange={(e) => setHelloNote(e.target.value)}
                    placeholder={`Hi ${invite.person.anonLabel}, great to connect!`}
                    maxLength={280}
                  />
                  <Button type="submit" className="w-full rounded-full" disabled={submitting}>
                    <UserPlus className="h-4 w-4" />
                    <span>{submitting ? "Sending..." : "Send connection request"}</span>
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
