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

export interface AdminUserItem {
  id: string;
  handle: string;
  anonLabel: string;
  displayName: string;
  email: string;
  avatarColor: string;
  discoverable: boolean;
  isAdmin: boolean;
  isSuspended: boolean;
  createdAt: string;
}

export interface AdminOverviewPayload {
  stats: {
    totalUsers: number;
    suspendedUsers: number;
    adminUsers: number;
    activeSessions: number;
    totalConnections: number;
    acceptedConnections: number;
    pendingConnections: number;
    revealedConnections: number;
    totalMessages: number;
  };
  users: AdminUserItem[];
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

export interface PrivateNote {
  note: string;
  tags: string[];
  updatedAt: string;
}

export interface ThreadMessage {
  id: string;
  connectionId: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface AcceptedConnectionItem {
  connectionId: string;
  connectedAt: string;
  helloNote: string;
  initiatedByMe: boolean;
  revealState: RevealState;
  person: PublicProfile;
  contact: ConnectedContactDetails | null;
  privateNote: PrivateNote | null;
  lastMessage: {
    id: string;
    senderId: string;
    body: string;
    createdAt: string;
  } | null;
  unreadCount: number;
}

export interface PendingRequestItem {
  connectionId: string;
  createdAt: string;
  helloNote: string;
  person: PublicProfile;
}

export interface ConnectionsPayload {
  accepted: AcceptedConnectionItem[];
  incoming: PendingRequestItem[];
  outgoing: PendingRequestItem[];
}

export interface DiscoverPersonItem {
  person: PublicProfile;
  relationship: RelationshipState;
}
