export interface UserRow {
  id: string;
  handle: string;
  anon_code: string;
  email: string;
  password_hash: string;
  display_name: string;
  headline: string;
  bio: string;
  location: string;
  interests: string; // JSON string[]
  contact_email: string;
  contact_website: string;
  contact_note: string;
  discoverable: number;
  share_contact: number;
  is_admin: number;
  is_suspended: number;
  invite_code: string;
  avatar_color: string;
  created_at: string;
}

export interface ConnectionRow {
  id: string;
  requester_id: string;
  recipient_id: string;
  pair_key: string;
  status: "pending" | "accepted";
  hello_note: string;
  requester_revealed: number;
  recipient_revealed: number;
  revealed_at: string | null;
  created_at: string;
  accepted_at: string | null;
}

export interface ConnectionNoteRow {
  owner_id: string;
  target_id: string;
  note: string;
  tags: string; // JSON string[]
  updated_at: string;
}

export interface MessageRow {
  id: string;
  connection_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface PublicProfile {
  id: string;
  revealed: boolean;
  anonLabel: string;
  handle: string | null;
  displayName: string;
  headline: string;
  bio: string;
  location: string;
  interests: string[];
  avatarColor: string;
  discoverable: boolean;
  shareContact: boolean;
  createdAt: string;
}

export interface ConnectedContactDetails {
  contactEmail: string;
  contactWebsite: string;
  contactNote: string;
}

export interface SelfProfile
  extends Omit<PublicProfile, "handle" | "revealed">,
    ConnectedContactDetails {
  handle: string;
  email: string;
  isAdmin: boolean;
  inviteCode: string;
}

export interface RevealState {
  iRevealed: boolean;
  theyRevealed: boolean;
  bothRevealed: boolean;
  revealedAt: string | null;
}

export type RelationshipState =
  | { status: "none" }
  | { status: "incoming_pending"; connectionId: string }
  | { status: "outgoing_pending"; connectionId: string }
  | { status: "accepted"; connectionId: string };
