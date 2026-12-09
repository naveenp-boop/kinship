import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, Copy, KeyRound, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PersonAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { SelfProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

const AVATAR_SWATCHES = [
  "#224038",
  "#b85032",
  "#465c4b",
  "#6e4e37",
  "#335463",
  "#7a4957",
];

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [{ title: "Profile & Privacy — Kinship" }],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = React.useState("");
  const [headline, setHeadline] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [interestsText, setInterestsText] = React.useState("");
  const [avatarColor, setAvatarColor] = React.useState("#224038");

  const [contactEmail, setContactEmail] = React.useState("");
  const [contactWebsite, setContactWebsite] = React.useState("");
  const [contactNote, setContactNote] = React.useState("");
  const [discoverable, setDiscoverable] = React.useState(true);
  const [shareContact, setShareContact] = React.useState(true);

  const [saving, setSaving] = React.useState(false);
  const [saveMessage, setSaveMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [copiedInvite, setCopiedInvite] = React.useState(false);
  const [rotatingInvite, setRotatingInvite] = React.useState(false);

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [passwordStatus, setPasswordStatus] = React.useState<string | null>(null);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [changingPassword, setChangingPassword] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !user) {
      void navigate({ to: "/auth" });
    }
  }, [loading, user, navigate]);

  React.useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setHeadline(user.headline);
    setLocation(user.location);
    setBio(user.bio);
    setInterestsText(user.interests.join(", "));
    setAvatarColor(user.avatarColor);
    setContactEmail(user.contactEmail);
    setContactWebsite(user.contactWebsite);
    setContactNote(user.contactNote);
    setDiscoverable(user.discoverable);
    setShareContact(user.shareContact);
  }, [user]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setError(null);

    const interests = interestsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await apiFetch<{ user: SelfProfile }>("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          displayName,
          headline,
          location,
          bio,
          interests,
          avatarColor,
          contactEmail,
          contactWebsite,
          contactNote,
          discoverable,
          shareContact,
        }),
      });
      setUser(res.user);
      setSaveMessage("Profile & privacy settings saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyInvite() {
    if (!user) return;
    const url = `${window.location.origin}/invite/${user.inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setSaveMessage(`Invite link: ${url}`);
    }
  }

  async function handleRotateInvite() {
    if (!user) return;
    setRotatingInvite(true);
    try {
      const res = await apiFetch<{ inviteCode: string }>("/api/auth/invite-code/rotate", {
        method: "POST",
      });
      setUser({ ...user, inviteCode: res.inviteCode });
      setSaveMessage("Generated a fresh invite link. Previous links are now inactive.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not rotate invite link.");
    } finally {
      setRotatingInvite(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordStatus(null);
    setChangingPassword(true);
    try {
      await apiFetch("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setPasswordStatus("Password updated.");
    } catch (err) {
      setPasswordError(
        err instanceof ApiError ? err.message : "Could not update password.",
      );
    } finally {
      setChangingPassword(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-background grid place-items-center text-sm text-muted-foreground">
        Loading settings...
      </div>
    );
  }

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/invite/${user.inviteCode}`
      : `/invite/${user.inviteCode}`;

  return (
    <AppShell activeTab="settings">
      <div className="mx-auto max-w-3xl space-y-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground">
            Profile &amp; Privacy
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Decide how people find you and what only your connections can see.
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Your profile</CardTitle>
              <CardDescription>
                You appear as <strong className="text-primary">{user.anonLabel}</strong> until you and a connection both choose to reveal identities.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap items-center gap-4">
                <PersonAvatar name={displayName || user.displayName} color={avatarColor} size="lg" />
                <div>
                  <p className="text-sm font-medium text-foreground">Avatar color</p>
                  <div className="mt-2 flex items-center gap-2">
                    {AVATAR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setAvatarColor(swatch)}
                        aria-label={`Select color ${swatch}`}
                        className={cn(
                          "h-7 w-7 rounded-full transition-transform cursor-pointer",
                          avatarColor === swatch
                            ? "ring-2 ring-foreground ring-offset-2 scale-110"
                            : "opacity-80 hover:opacity-100",
                        )}
                        style={{ backgroundColor: swatch }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="settings-name" className="text-sm font-medium">
                    Full name
                  </label>
                  <Input
                    id="settings-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="settings-handle" className="text-sm font-medium">
                    Handle
                  </label>
                  <Input
                    id="settings-handle"
                    value={`@${user.handle}`}
                    disabled
                    className="bg-muted/60 text-muted-foreground"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="settings-headline" className="text-sm font-medium">
                    Headline
                  </label>
                  <Input
                    id="settings-headline"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="What you're working on or into"
                    maxLength={100}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="settings-location" className="text-sm font-medium">
                    Location
                  </label>
                  <Input
                    id="settings-location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="City, Country"
                    maxLength={80}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-bio" className="text-sm font-medium">
                  Short bio
                </label>
                <Textarea
                  id="settings-bio"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="A few calm lines about you..."
                  maxLength={500}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-interests" className="text-sm font-medium">
                  Interests
                </label>
                <Input
                  id="settings-interests"
                  value={interestsText}
                  onChange={(e) => setInterestsText(e.target.value)}
                  placeholder="Typography, Ceramics, Hiking (comma-separated)"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-accent" />
                <CardTitle>Private contact &amp; discovery</CardTitle>
              </div>
              <CardDescription>
                Contact details are never visible in search — only to people you have accepted.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-3">
                <label className="flex items-start gap-3 rounded-xl border bg-background/60 p-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={discoverable}
                    onChange={(e) => setDiscoverable(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-primary"
                  />
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Appear in Find people search
                    </p>
                    <p className="text-xs text-muted-foreground">
                      When unchecked, people can only find you with your exact @{user.handle} handle or personal invite link.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 rounded-xl border bg-background/60 p-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shareContact}
                    onChange={(e) => setShareContact(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-primary"
                  />
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Share contact details with accepted connections
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Your connections can see the email, website, or note below inside their thread with you.
                    </p>
                  </div>
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="contact-email" className="text-sm font-medium">
                    Shared email
                  </label>
                  <Input
                    id="contact-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@domain.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="contact-website" className="text-sm font-medium">
                    Website
                  </label>
                  <Input
                    id="contact-website"
                    value={contactWebsite}
                    onChange={(e) => setContactWebsite(e.target.value)}
                    placeholder="https://yoursite.example"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="contact-note" className="text-sm font-medium">
                  How to reach you
                </label>
                <Input
                  id="contact-note"
                  value={contactNote}
                  onChange={(e) => setContactNote(e.target.value)}
                  placeholder="e.g. Email is best; happy to grab coffee on Fridays."
                  maxLength={200}
                />
              </div>

              {error ? (
                <div className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {error}
                </div>
              ) : null}

              {saveMessage ? (
                <div className="rounded-lg bg-secondary px-3.5 py-2.5 text-sm text-primary">
                  {saveMessage}
                </div>
              ) : null}

              <Button type="submit" disabled={saving} className="rounded-full px-6">
                {saving ? "Saving..." : "Save changes"}
              </Button>
            </CardContent>
          </Card>
        </form>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-accent" />
              <CardTitle>Personal invite link</CardTitle>
            </div>
            <CardDescription>
              Share this link directly with someone you meet so they can connect even if your profile is hidden from search.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Input value={inviteUrl} readOnly className="bg-background font-mono text-xs" />
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleCopyInvite()}
                className="rounded-full shrink-0"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-4 w-4 text-primary" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>Copy link</span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={rotatingInvite}
                onClick={() => void handleRotateInvite()}
                className="rounded-full shrink-0"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Reset link</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-accent" />
              <CardTitle>Password</CardTitle>
            </div>
            <CardDescription>
              Signed in as {user.email}. Update your password anytime.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="current-password" className="text-sm font-medium">
                    Current password
                  </label>
                  <Input
                    id="current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="new-password" className="text-sm font-medium">
                    New password
                  </label>
                  <Input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    placeholder="At least 8 characters"
                    required
                  />
                </div>
              </div>

              {passwordError ? (
                <div className="rounded-lg bg-destructive/10 px-3.5 py-2 text-sm text-destructive">
                  {passwordError}
                </div>
              ) : null}
              {passwordStatus ? (
                <div className="rounded-lg bg-secondary px-3.5 py-2 text-sm text-primary">
                  {passwordStatus}
                </div>
              ) : null}

              <Button
                type="submit"
                variant="outline"
                disabled={changingPassword}
                className="rounded-full px-5"
              >
                {changingPassword ? "Updating..." : "Update password"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
