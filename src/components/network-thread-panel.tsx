import * as React from "react";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Mail,
  MapPin,
  Send,
  Sparkles,
  StickyNote,
  Unlock,
  UserMinus,
} from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import type { AcceptedConnectionItem, RevealState, ThreadMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface NetworkThreadPanelProps {
  item: AcceptedConnectionItem;
  currentUserId: string;
  onBackMobile: () => void;
  onNoteSaved: (connectionId: string, note: string, tags: string[]) => void;
  onMessageSent: (connectionId: string, message: ThreadMessage) => void;
  onMessagesRead: (connectionId: string) => void;
  onRevealChanged: (connectionId: string, revealState: RevealState) => Promise<void>;
  onDisconnect: (connectionId: string) => Promise<void>;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function NetworkThreadPanel({
  item,
  currentUserId,
  onBackMobile,
  onNoteSaved,
  onMessageSent,
  onMessagesRead,
  onRevealChanged,
  onDisconnect,
}: NetworkThreadPanelProps) {
  const [messages, setMessages] = React.useState<ThreadMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = React.useState(true);
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);

  const [noteOpen, setNoteOpen] = React.useState(false);
  const [noteText, setNoteText] = React.useState(item.privateNote?.note ?? "");
  const [tagsInput, setTagsInput] = React.useState(
    (item.privateNote?.tags ?? []).join(", "),
  );
  const [savingNote, setSavingNote] = React.useState(false);
  const [noteStatus, setNoteStatus] = React.useState<string | null>(null);

  const [revealBusy, setRevealBusy] = React.useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const messagesContainerRef = React.useRef<HTMLDivElement | null>(null);
  const unreadCountRef = React.useRef(item.unreadCount);
  unreadCountRef.current = item.unreadCount;

  const { revealState } = item;
  const isRevealed = revealState.bothRevealed && item.person.revealed;

  React.useEffect(() => {
    setNoteText(item.privateNote?.note ?? "");
    setTagsInput((item.privateNote?.tags ?? []).join(", "));
    setNoteStatus(null);
    setConfirmDisconnect(false);
    setError(null);
  }, [item.connectionId, item.privateNote]);

  React.useEffect(() => {
    let active = true;
    setLoadingMessages(true);
    apiFetch<{ messages: ThreadMessage[] }>(
      `/api/connections/${item.connectionId}/messages`,
    )
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        if (unreadCountRef.current > 0) {
          onMessagesRead(item.connectionId);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "Could not load thread.");
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });

    return () => {
      active = false;
    };
  }, [item.connectionId, onMessagesRead]);

  React.useEffect(() => {
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  async function sendCurrentDraft() {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: ThreadMessage }>(
        `/api/connections/${item.connectionId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ body: trimmed }),
        },
      );
      setMessages((prev) => [...prev, res.message]);
      setDraft("");
      onMessageSent(item.connectionId, res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    await sendCurrentDraft();
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    setSavingNote(true);
    setNoteStatus(null);
    setError(null);
    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      const res = await apiFetch<{ note: string; tags: string[] }>(
        `/api/connections/${item.connectionId}/note`,
        {
          method: "PUT",
          body: JSON.stringify({ note: noteText, tags: parsedTags }),
        },
      );
      onNoteSaved(item.connectionId, res.note, res.tags);
      setNoteStatus("Saved privately");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save note.");
    } finally {
      setSavingNote(false);
    }
  }

  async function handleOfferReveal() {
    setRevealBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ revealState: RevealState }>(
        `/api/connections/${item.connectionId}/reveal`,
        { method: "POST" },
      );
      await onRevealChanged(item.connectionId, res.revealState);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update reveal status.");
    } finally {
      setRevealBusy(false);
    }
  }

  async function handleWithdrawReveal() {
    setRevealBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ revealState: RevealState }>(
        `/api/connections/${item.connectionId}/reveal`,
        { method: "DELETE" },
      );
      await onRevealChanged(item.connectionId, res.revealState);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not cancel reveal offer.");
    } finally {
      setRevealBusy(false);
    }
  }

  async function handleConfirmDisconnect() {
    setDisconnecting(true);
    setError(null);
    try {
      await onDisconnect(item.connectionId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove connection.");
      setDisconnecting(false);
    }
  }

  return (
    <div className="flex h-full flex-col rounded-2xl border bg-card shadow-xs overflow-hidden">
      {/* Header */}
      <div className="border-b bg-background/60 px-5 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBackMobile}
              className="lg:hidden -ml-2 shrink-0"
              aria-label="Back to connections"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <PersonAvatar
              name={item.person.displayName}
              color={item.person.avatarColor}
              anonymous={!isRevealed}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="font-display text-xl font-semibold text-foreground truncate">
                  {isRevealed ? item.person.displayName : item.person.anonLabel}
                </h2>
                {isRevealed && item.person.handle ? (
                  <span className="text-sm text-muted-foreground">@{item.person.handle}</span>
                ) : (
                  <Badge variant="outline" className="text-[11px]">
                    <EyeOff className="h-3 w-3" />
                    <span>Identity hidden</span>
                  </Badge>
                )}
              </div>

              {isRevealed && item.person.headline ? (
                <p className="text-sm text-foreground/85">{item.person.headline}</p>
              ) : null}

              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {isRevealed && item.person.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {item.person.location}
                  </span>
                ) : null}
                <span>
                  Connected{" "}
                  {new Date(item.connectedAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
                {isRevealed ? (
                  <span className="inline-flex items-center gap-1 text-primary font-medium">
                    <Unlock className="h-3 w-3 text-accent" />
                    Profiles unlocked
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant={noteOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setNoteOpen((v) => !v)}
              className="rounded-full"
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Private note</span>
            </Button>

            {!confirmDisconnect ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setConfirmDisconnect(true)}
                title="Remove connection"
                aria-label="Remove connection"
              >
                <UserMinus className="h-4 w-4 text-muted-foreground" />
              </Button>
            ) : (
              <div className="flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-1">
                <span className="text-xs font-medium text-destructive px-1">Disconnect?</span>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={disconnecting}
                  onClick={() => void handleConfirmDisconnect()}
                  className="h-6 rounded-full px-2.5 text-xs"
                >
                  {disconnecting ? "..." : "Yes"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmDisconnect(false)}
                  className="h-6 rounded-full px-2 text-xs"
                >
                  No
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Mutual Reveal Banner when still anonymous */}
        {!isRevealed ? (
          <div
            className={cn(
              "mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs",
              revealState.theyRevealed && !revealState.iRevealed
                ? "border-accent/40 bg-accent/10 text-foreground"
                : "bg-secondary/55 text-foreground",
            )}
          >
            <div className="flex items-start gap-2.5">
              {revealState.theyRevealed && !revealState.iRevealed ? (
                <Sparkles className="h-4 w-4 text-accent shrink-0 mt-0.5" />
              ) : (
                <Lock className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              )}
              <div>
                {revealState.theyRevealed && !revealState.iRevealed ? (
                  <>
                    <p className="font-semibold text-foreground">
                      They offered to reveal their identity
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Click reveal if you’re ready too — both profiles will unlock to each other at once.
                    </p>
                  </>
                ) : revealState.iRevealed ? (
                  <>
                    <p className="font-semibold text-primary">
                      You offered to reveal your identity
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Waiting for {item.person.anonLabel} to reveal too. Until then, your profile stays completely hidden.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-primary">
                      Anonymous chat — neither profile is visible yet
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Chat first. Only if you both choose to reveal will your real names, bios, and contact info unlock.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="shrink-0 flex items-center gap-2">
              {revealState.iRevealed ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={revealBusy}
                  onClick={() => void handleWithdrawReveal()}
                  className="rounded-full bg-card"
                >
                  {revealBusy ? "..." : "Cancel offer"}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant={revealState.theyRevealed ? "accent" : "default"}
                  disabled={revealBusy}
                  onClick={() => void handleOfferReveal()}
                  className="rounded-full"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>
                    {revealBusy
                      ? "Updating..."
                      : revealState.theyRevealed
                        ? "Reveal & unlock profiles"
                        : "Offer to reveal identity"}
                  </span>
                </Button>
              )}
            </div>
          </div>
        ) : null}

        {/* Unlocked Profile Details (ONLY rendered after mutual reveal) */}
        {isRevealed ? (
          <>
            {item.person.bio ? (
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                {item.person.bio}
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {item.person.interests.map((interest) => (
                <Badge key={interest} variant="secondary">
                  {interest}
                </Badge>
              ))}
              {item.privateNote?.tags.map((tag) => (
                <Badge key={`tag-${tag}`} variant="accent">
                  #{tag}
                </Badge>
              ))}
            </div>

            {item.contact &&
            (item.contact.contactEmail || item.contact.contactWebsite || item.contact.contactNote) ? (
              <div className="mt-3.5 rounded-xl border bg-background/80 px-3.5 py-2.5 text-xs text-muted-foreground space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-primary">
                  <Lock className="h-3 w-3 text-accent" />
                  <span>Shared with connections</span>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {item.contact.contactEmail ? (
                    <a
                      href={`mailto:${item.contact.contactEmail}`}
                      className="inline-flex items-center gap-1.5 text-foreground hover:text-accent transition-colors"
                    >
                      <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                      {item.contact.contactEmail}
                    </a>
                  ) : null}
                  {item.contact.contactWebsite ? (
                    <a
                      href={item.contact.contactWebsite}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-foreground hover:text-accent transition-colors"
                    >
                      <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                      {item.contact.contactWebsite.replace(/^https?:\/\//, "")}
                    </a>
                  ) : null}
                </div>
                {item.contact.contactNote ? (
                  <p className="text-muted-foreground">{item.contact.contactNote}</p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : item.privateNote?.tags.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {item.privateNote.tags.map((tag) => (
              <Badge key={`tag-${tag}`} variant="accent">
                #{tag}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      {/* Collapsible Private Note Editor */}
      {noteOpen ? (
        <form
          onSubmit={handleSaveNote}
          className="border-b bg-secondary/45 px-5 py-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
              <Lock className="h-3.5 w-3.5 text-accent" />
              <span>
                Private note about {isRevealed ? item.person.displayName : item.person.anonLabel} (only visible to you)
              </span>
            </div>
            {noteStatus ? (
              <span className="text-xs font-medium text-primary">{noteStatus}</span>
            ) : null}
          </div>

          <Textarea
            value={noteText}
            onChange={(e) => {
              setNoteText(e.target.value);
              setNoteStatus(null);
            }}
            placeholder="Jot down something to remember about this conversation..."
            className="min-h-[72px] bg-card"
            maxLength={1000}
          />

          <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
            <Input
              value={tagsInput}
              onChange={(e) => {
                setTagsInput(e.target.value);
                setNoteStatus(null);
              }}
              placeholder="Personal tags (comma-separated, e.g. Book recs, Ceramic)"
              className="bg-card h-9 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              disabled={savingNote}
              className="rounded-full shrink-0"
            >
              {savingNote ? "Saving..." : "Save note"}
            </Button>
          </div>
        </form>
      ) : null}

      {/* 1-on-1 Thread Messages */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-5 py-5 space-y-3.5 min-h-[260px] max-h-[440px]"
      >
        {item.helloNote ? (
          <div className="mx-auto max-w-md rounded-xl border border-dashed bg-background/70 px-4 py-2.5 text-center text-xs text-muted-foreground">
            <span className="font-medium text-primary">
              {item.initiatedByMe
                ? "Your opening hello"
                : `${isRevealed ? item.person.displayName : item.person.anonLabel}'s hello`}
              :
            </span>{" "}
            “{item.helloNote}”
          </div>
        ) : null}

        {loadingMessages ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading thread...</p>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-display text-base font-medium text-foreground">
              Start a quiet thread with{" "}
              {isRevealed ? item.person.displayName : item.person.anonLabel}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isRevealed
                ? "Only the two of you can read anything written here."
                : "Your real identity stays hidden until you both choose to reveal."}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === currentUserId;
            return (
              <div
                key={msg.id}
                className={cn("flex flex-col", isMine ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap",
                    isMine
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-secondary text-foreground rounded-bl-sm",
                  )}
                >
                  {msg.body}
                </div>
                <span className="mt-1 px-1 text-[11px] text-muted-foreground">
                  {formatTimestamp(msg.createdAt)}
                </span>
              </div>
            );
          })
        )}
      </div>

      {error ? (
        <div className="mx-5 mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {/* Message Composer */}
      <form
        onSubmit={handleSendMessage}
        className="border-t bg-background/50 p-3.5 flex items-end gap-2.5"
      >
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendCurrentDraft();
            }
          }}
          placeholder={`Write a note to ${
            isRevealed ? item.person.displayName : item.person.anonLabel
          }...`}
          rows={1}
          maxLength={2000}
          className="min-h-[42px] max-h-32 resize-none bg-card py-2.5"
        />
        <Button
          type="submit"
          size="icon"
          disabled={sending || !draft.trim()}
          className="h-10 w-10 rounded-full shrink-0"
          aria-label="Send message"
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
