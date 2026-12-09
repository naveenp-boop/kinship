import crypto from "node:crypto";
import { hashPassword, makePairKey } from "./auth.ts";
import {
  createLocalDbClient,
  createTursoDbClient,
  type DbClient,
} from "./db-client.ts";
import type {
  ConnectedContactDetails,
  ConnectionNoteRow,
  ConnectionRow,
  MessageRow,
  PublicProfile,
  RevealState,
  SelfProfile,
  UserRow,
} from "./types.ts";

const ANON_ADJECTIVES = [
  "Quiet",
  "Still",
  "Amber",
  "Silver",
  "Cedar",
  "Misty",
  "Warm",
  "Soft",
  "Linen",
  "Dusk",
];

const ANON_NOUNS = [
  "Finch",
  "Harbor",
  "Lantern",
  "Willow",
  "Pebble",
  "Meadow",
  "Reed",
  "Cove",
  "Lark",
  "Brook",
];

export async function generateAnonCode(db?: DbClient): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const adj = ANON_ADJECTIVES[crypto.randomInt(0, ANON_ADJECTIVES.length)];
    const noun = ANON_NOUNS[crypto.randomInt(0, ANON_NOUNS.length)];
    const num = crypto.randomInt(100, 999);
    const candidate = `${adj} ${noun} #${num}`;
    if (!db) return candidate;
    const existing = await db.queryOne<{ id: string }>(
      "SELECT id FROM users WHERE anon_code = ?",
      [candidate],
    );
    if (!existing) return candidate;
  }
  return `Anon #${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export function toMaskedProfile(row: UserRow): PublicProfile {
  return {
    id: row.id,
    revealed: false,
    anonLabel: row.anon_code,
    handle: null,
    displayName: row.anon_code,
    headline: "",
    bio: "",
    location: "",
    interests: [],
    avatarColor: "#5c6662",
    discoverable: Boolean(row.discoverable),
    shareContact: false,
    createdAt: row.created_at,
  };
}

export function toRevealedProfile(row: UserRow): PublicProfile {
  return {
    id: row.id,
    revealed: true,
    anonLabel: row.anon_code,
    handle: row.handle,
    displayName: row.display_name,
    headline: row.headline,
    bio: row.bio,
    location: row.location,
    interests: parseJsonStringArray(row.interests),
    avatarColor: row.avatar_color,
    discoverable: Boolean(row.discoverable),
    shareContact: Boolean(row.share_contact),
    createdAt: row.created_at,
  };
}

export function isConnectionMutuallyRevealed(conn: ConnectionRow | undefined): boolean {
  return Boolean(
    conn &&
      conn.status === "accepted" &&
      Number(conn.requester_revealed) === 1 &&
      Number(conn.recipient_revealed) === 1,
  );
}

export function toRevealState(conn: ConnectionRow, viewerId: string): RevealState {
  const isRequester = conn.requester_id === viewerId;
  const iRevealed = isRequester
    ? Number(conn.requester_revealed) === 1
    : Number(conn.recipient_revealed) === 1;
  const theyRevealed = isRequester
    ? Number(conn.recipient_revealed) === 1
    : Number(conn.requester_revealed) === 1;
  return {
    iRevealed,
    theyRevealed,
    bothRevealed: iRevealed && theyRevealed,
    revealedAt: conn.revealed_at,
  };
}

export function toContactDetails(row: UserRow): ConnectedContactDetails | null {
  if (!Number(row.share_contact)) return null;
  return {
    contactEmail: row.contact_email,
    contactWebsite: row.contact_website,
    contactNote: row.contact_note,
  };
}

export function toSelfProfile(row: UserRow): SelfProfile {
  return {
    id: row.id,
    anonLabel: row.anon_code,
    handle: row.handle,
    displayName: row.display_name,
    headline: row.headline,
    bio: row.bio,
    location: row.location,
    interests: parseJsonStringArray(row.interests),
    avatarColor: row.avatar_color,
    discoverable: Boolean(row.discoverable),
    shareContact: Boolean(row.share_contact),
    createdAt: row.created_at,
    email: row.email,
    isAdmin: Boolean(row.is_admin),
    inviteCode: row.invite_code,
    contactEmail: row.contact_email,
    contactWebsite: row.contact_website,
    contactNote: row.contact_note,
  };
}

async function ensureColumn(
  db: DbClient,
  table: string,
  column: string,
  alterSql: string,
): Promise<void> {
  const cols = await db.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    await db.execute(alterSql);
  }
}

export interface CreateDatabaseOptions {
  dbPath?: string;
  tursoUrl?: string;
  tursoAuthToken?: string;
  seedDemo?: boolean;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    anon_code TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    headline TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    interests TEXT NOT NULL DEFAULT '[]',
    contact_email TEXT NOT NULL DEFAULT '',
    contact_website TEXT NOT NULL DEFAULT '',
    contact_note TEXT NOT NULL DEFAULT '',
    discoverable INTEGER NOT NULL DEFAULT 1,
    share_contact INTEGER NOT NULL DEFAULT 1,
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_suspended INTEGER NOT NULL DEFAULT 0,
    invite_code TEXT UNIQUE NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#224038',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pair_key TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    hello_note TEXT NOT NULL DEFAULT '',
    requester_revealed INTEGER NOT NULL DEFAULT 0,
    recipient_revealed INTEGER NOT NULL DEFAULT 0,
    revealed_at TEXT,
    created_at TEXT NOT NULL,
    accepted_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS connection_notes (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (owner_id, target_id)
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_connections_requester ON connections(requester_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_connections_recipient ON connections(recipient_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_connection ON messages(connection_id, created_at)`,
];

export async function createDatabase(
  options: CreateDatabaseOptions = {},
): Promise<DbClient> {
  const tursoUrl = options.tursoUrl ?? process.env.TURSO_DATABASE_URL;
  const tursoToken = options.tursoAuthToken ?? process.env.TURSO_AUTH_TOKEN;

  const db = tursoUrl
    ? await createTursoDbClient(tursoUrl, tursoToken)
    : await createLocalDbClient(options.dbPath);

  await db.execStatements(SCHEMA_STATEMENTS);

  await ensureColumn(
    db,
    "users",
    "anon_code",
    "ALTER TABLE users ADD COLUMN anon_code TEXT NOT NULL DEFAULT ''",
  );
  await ensureColumn(
    db,
    "users",
    "is_admin",
    "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0",
  );
  await ensureColumn(
    db,
    "users",
    "is_suspended",
    "ALTER TABLE users ADD COLUMN is_suspended INTEGER NOT NULL DEFAULT 0",
  );
  await ensureColumn(
    db,
    "connections",
    "requester_revealed",
    "ALTER TABLE connections ADD COLUMN requester_revealed INTEGER NOT NULL DEFAULT 0",
  );
  await ensureColumn(
    db,
    "connections",
    "recipient_revealed",
    "ALTER TABLE connections ADD COLUMN recipient_revealed INTEGER NOT NULL DEFAULT 0",
  );
  await ensureColumn(
    db,
    "connections",
    "revealed_at",
    "ALTER TABLE connections ADD COLUMN revealed_at TEXT",
  );

  const missingAnonUsers = await db.queryAll<{ id: string }>(
    "SELECT id FROM users WHERE anon_code = '' OR anon_code IS NULL",
  );
  for (const row of missingAnonUsers) {
    const code = await generateAnonCode(db);
    await db.execute("UPDATE users SET anon_code = ? WHERE id = ?", [code, row.id]);
  }

  const shouldSeed = options.seedDemo ?? process.env.NODE_ENV !== "production";
  if (shouldSeed) {
    await seedIfEmpty(db);
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail) {
    await db.execute(
      "UPDATE users SET is_admin = 1, discoverable = 0 WHERE lower(email) = ?",
      [adminEmail],
    );
    await db.execute(
      "UPDATE users SET is_admin = 0 WHERE handle = 'ava' AND lower(email) != ?",
      [adminEmail],
    );
  } else if (shouldSeed) {
    const adminCount = await db.queryOne<{ count: number }>(
      "SELECT COUNT(*) as count FROM users WHERE is_admin = 1",
    );
    if (!adminCount || Number(adminCount.count) === 0) {
      await db.execute("UPDATE users SET is_admin = 1 WHERE handle = 'ava'");
    }
  }

  return db;
}

async function seedIfEmpty(db: DbClient): Promise<void> {
  const countRow = await db.queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM users",
  );
  if (countRow && Number(countRow.count) > 0) return;

  const now = new Date();
  const isoOffset = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * 60_000).toISOString();

  const demoPasswordHash = hashPassword("kinship-demo-123");

  const users = [
    {
      id: crypto.randomUUID(),
      handle: "ava",
      anonCode: "Quiet Finch #418",
      email: "ava@kinship.example",
      displayName: "Ava Lin",
      headline: "Bookbinder & independent typographer",
      bio: "Designing quiet print editions, collecting field recordings, and hosting Sunday tea walks.",
      location: "Portland, OR",
      interests: ["Typography", "Bookbinding", "Tea", "Field Recording"],
      contactEmail: "ava.lin@studio.example",
      contactWebsite: "https://avalin.example",
      contactNote: "Email is best; always happy to grab coffee in SE Portland.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "ava-kinship-demo",
      avatarColor: "#224038",
      createdAt: isoOffset(1440 * 14),
    },
    {
      id: crypto.randomUUID(),
      handle: "leo",
      anonCode: "Cedar Harbor #702",
      email: "leo@kinship.example",
      displayName: "Leo Vance",
      headline: "Civic software architect",
      bio: "Building local-first tools for neighborhood libraries and community land trusts.",
      location: "Seattle, WA",
      interests: ["Local-first", "Urbanism", "Cycling", "Cooking"],
      contactEmail: "leo@civictools.example",
      contactWebsite: "https://leovance.example",
      contactNote: "Usually reachable after 5pm Pacific.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "leo-kinship-demo",
      avatarColor: "#b85032",
      createdAt: isoOffset(1440 * 12),
    },
    {
      id: crypto.randomUUID(),
      handle: "mia",
      anonCode: "Amber Willow #319",
      email: "mia@kinship.example",
      displayName: "Mia Okafor",
      headline: "Ceramicist & studio educator",
      bio: "Throwing stoneware, teaching weekend wheel classes, and trading sourdough starters.",
      location: "Chicago, IL",
      interests: ["Ceramics", "Sourdough", "Botanicals", "Architecture"],
      contactEmail: "mia@clayhouse.example",
      contactWebsite: "https://miaokafor.example",
      contactNote: "Studio hours Thu-Sun.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "mia-kinship-demo",
      avatarColor: "#465c4b",
      createdAt: isoOffset(1440 * 10),
    },
    {
      id: crypto.randomUUID(),
      handle: "raj",
      anonCode: "Still Brook #845",
      email: "raj@kinship.example",
      displayName: "Rajesh Patel",
      headline: "Acoustic ecologist & writer",
      bio: "Listening to watershed soundscapes and writing long-form essays on slow travel.",
      location: "Boulder, CO",
      interests: ["Soundscapes", "Essays", "Hiking", "Photography"],
      contactEmail: "raj@watershed.example",
      contactWebsite: "https://rajpatel.example",
      contactNote: "In the mountains on Fridays.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "raj-kinship-demo",
      avatarColor: "#6e4e37",
      createdAt: isoOffset(1440 * 8),
    },
    {
      id: crypto.randomUUID(),
      handle: "elena",
      anonCode: "Silver Reed #526",
      email: "elena@kinship.example",
      displayName: "Elena Rostova",
      headline: "Botanical illustrator",
      bio: "Drawing native wildflowers and keeping an analog correspondence notebook.",
      location: "Burlington, VT",
      interests: ["Illustration", "Botany", "Letters", "Gardening"],
      contactEmail: "elena@flora.example",
      contactWebsite: "https://elenarostova.example",
      contactNote: "Prefers thoughtful emails over quick texts.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "elena-kinship-demo",
      avatarColor: "#335463",
      createdAt: isoOffset(1440 * 6),
    },
    {
      id: crypto.randomUUID(),
      handle: "sam",
      anonCode: "Warm Lantern #614",
      email: "sam@kinship.example",
      displayName: "Samira Haddad",
      headline: "Independent radio producer",
      bio: "Producing short audio documentaries about neighborhood craftspeople and night bakers.",
      location: "Montreal, QC",
      interests: ["Audio", "Radio", "Baking", "Cycling"],
      contactEmail: "samira@nightshift.example",
      contactWebsite: "https://samirahaddad.example",
      contactNote: "Say hello anytime — I love trading book recs.",
      discoverable: 1,
      shareContact: 1,
      inviteCode: "sam-kinship-demo",
      avatarColor: "#7a4957",
      createdAt: isoOffset(1440 * 4),
    },
  ];

  for (const u of users) {
    await db.execute(
      `INSERT INTO users (
        id, handle, anon_code, email, password_hash, display_name, headline, bio, location,
        interests, contact_email, contact_website, contact_note, discoverable,
        share_contact, invite_code, avatar_color, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        u.id,
        u.handle,
        u.anonCode,
        u.email,
        demoPasswordHash,
        u.displayName,
        u.headline,
        u.bio,
        u.location,
        JSON.stringify(u.interests),
        u.contactEmail,
        u.contactWebsite,
        u.contactNote,
        u.discoverable,
        u.shareContact,
        u.inviteCode,
        u.avatarColor,
        u.createdAt,
      ],
    );
  }

  const [ava, leo, mia, raj, elena] = users;

  const connAvaLeo = crypto.randomUUID();
  await db.execute(
    `INSERT INTO connections (
      id, requester_id, recipient_id, pair_key, status, hello_note,
      requester_revealed, recipient_revealed, revealed_at, created_at, accepted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      connAvaLeo,
      ava.id,
      leo.id,
      makePairKey(ava.id, leo.id),
      "accepted",
      "Loved talking about neighborhood libraries — happy to keep chatting here.",
      1,
      1,
      isoOffset(1440 * 4),
      isoOffset(1440 * 5),
      isoOffset(1440 * 5 - 30),
    ],
  );

  const connAvaMia = crypto.randomUUID();
  await db.execute(
    `INSERT INTO connections (
      id, requester_id, recipient_id, pair_key, status, hello_note,
      requester_revealed, recipient_revealed, revealed_at, created_at, accepted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      connAvaMia,
      mia.id,
      ava.id,
      makePairKey(mia.id, ava.id),
      "accepted",
      "Hey there, would love to chat anonymously and trade reading recs.",
      1,
      0,
      null,
      isoOffset(1440 * 3),
      isoOffset(1440 * 3 - 45),
    ],
  );

  const connRajAva = crypto.randomUUID();
  await db.execute(
    `INSERT INTO connections (
      id, requester_id, recipient_id, pair_key, status, hello_note,
      requester_revealed, recipient_revealed, revealed_at, created_at, accepted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      connRajAva,
      raj.id,
      ava.id,
      makePairKey(raj.id, ava.id),
      "pending",
      "Hi! Saw your thread in Kinship — would love to chat anonymously.",
      0,
      0,
      null,
      isoOffset(180),
      null,
    ],
  );

  const connAvaElena = crypto.randomUUID();
  await db.execute(
    `INSERT INTO connections (
      id, requester_id, recipient_id, pair_key, status, hello_note,
      requester_revealed, recipient_revealed, revealed_at, created_at, accepted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      connAvaElena,
      ava.id,
      elena.id,
      makePairKey(ava.id, elena.id),
      "pending",
      "Hello! Always glad to start a quiet thread.",
      0,
      0,
      null,
      isoOffset(90),
      null,
    ],
  );

  await db.execute(
    `INSERT INTO connection_notes (owner_id, target_id, note, tags, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      ava.id,
      leo.id,
      "Met at the Pacific Northwest local-first meetup. Ask about the library catalog prototype next month.",
      JSON.stringify(["Seattle", "Local-first"]),
      isoOffset(1440 * 2),
    ],
  );

  const msgs = [
    [
      crypto.randomUUID(),
      connAvaLeo,
      ava.id,
      "So glad we connected here, Leo. Did the neighborhood bookmobile project launch yet?",
      isoOffset(1440 * 4),
      isoOffset(1440 * 4 - 10),
    ],
    [
      crypto.randomUUID(),
      connAvaLeo,
      leo.id,
      "Yes! First Saturday route went smoothly — 42 books checked out without a single spreadsheet.",
      isoOffset(1440 * 3 + 200),
      isoOffset(1440 * 3 + 180),
    ],
    [
      crypto.randomUUID(),
      connAvaLeo,
      leo.id,
      "Let me know next time you're up in Seattle and we'll grab tea by the ferry.",
      isoOffset(120),
      null,
    ],
    [
      crypto.randomUUID(),
      connAvaMia,
      mia.id,
      "I've really enjoyed talking about ceramics and baking! Whenever you're ready, I offered to reveal my profile.",
      isoOffset(600),
      isoOffset(580),
    ],
  ];

  for (const m of msgs) {
    await db.execute(
      `INSERT INTO messages (id, connection_id, sender_id, body, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      m,
    );
  }
}

export async function getConnectionBetween(
  db: DbClient,
  userA: string,
  userB: string,
): Promise<ConnectionRow | undefined> {
  return db.queryOne<ConnectionRow>(
    "SELECT * FROM connections WHERE pair_key = ?",
    [makePairKey(userA, userB)],
  );
}

export async function getNoteFor(
  db: DbClient,
  ownerId: string,
  targetId: string,
): Promise<ConnectionNoteRow | undefined> {
  return db.queryOne<ConnectionNoteRow>(
    "SELECT * FROM connection_notes WHERE owner_id = ? AND target_id = ?",
    [ownerId, targetId],
  );
}

export async function getUnreadCountForConnection(
  db: DbClient,
  connectionId: string,
  viewerId: string,
): Promise<number> {
  const row = await db.queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM messages WHERE connection_id = ? AND sender_id != ? AND read_at IS NULL",
    [connectionId, viewerId],
  );
  return Number(row?.count ?? 0);
}

export async function getLastMessageForConnection(
  db: DbClient,
  connectionId: string,
): Promise<MessageRow | undefined> {
  return db.queryOne<MessageRow>(
    "SELECT * FROM messages WHERE connection_id = ? ORDER BY created_at DESC LIMIT 1",
    [connectionId],
  );
}
