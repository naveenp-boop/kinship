import crypto from "node:crypto";
import fs from "node:fs";
import readline from "node:readline";
import { generateInviteCode, hashPassword } from "../server/auth.ts";
import { createDatabase, generateAnonCode } from "../server/db.ts";
import type { UserRow } from "../server/types.ts";

if (fs.existsSync(".env")) {
  process.loadEnvFile(".env");
}

const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function promptLine(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, (ans) => resolve(ans.trim())));
}

function promptSecret(question: string): Promise<string> {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(question, (ans) => {
        rl.close();
        resolve(ans);
      });
      return;
    }

    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();

    let value = "";
    const onData = (chunk: Buffer) => {
      const str = chunk.toString("utf8");
      for (const ch of str) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(Boolean(wasRaw));
          process.stdout.write("\n");
          process.exit(1);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        value += ch;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const emailInput =
      process.env.ADMIN_EMAIL?.trim() ||
      (await promptLine(rl, "Admin email: "));
    const email = emailInput.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      console.error("Invalid email address.");
      process.exit(1);
    }

    const db = await createDatabase({
      dbPath: process.env.DB_PATH || undefined,
      tursoUrl: process.env.TURSO_DATABASE_URL,
      tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
      seedDemo: false,
    });

    try {
      const existing = await db.queryOne<UserRow>(
        "SELECT * FROM users WHERE lower(email) = ?",
        [email],
      );

      rl.close();
      const password =
        process.env.ADMIN_PASSWORD ||
        (await promptSecret("Admin password (8–128 chars, hidden): "));

      if (password.length < 8 || password.length > 128) {
        console.error("Password must be between 8 and 128 characters.");
        process.exit(1);
      }

      const passwordHash = hashPassword(password);

      if (existing) {
        await db.execute(
          "UPDATE users SET password_hash = ?, is_admin = 1, is_suspended = 0, discoverable = 0 WHERE id = ?",
          [passwordHash, existing.id],
        );
        await db.execute("DELETE FROM sessions WHERE user_id = ?", [existing.id]);
      } else {
        const handleBase = email.split("@")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "") || "admin";
        let handle = handleBase.slice(0, 24);
        if (!HANDLE_RE.test(handle)) handle = "admin";
        const handleTaken = await db.queryOne<{ id: string }>(
          "SELECT id FROM users WHERE handle = ?",
          [handle],
        );
        if (handleTaken) {
          handle = `${handle.slice(0, 22)}_${crypto.randomInt(100, 999)}`;
        }

        const userId = crypto.randomUUID();
        const now = new Date().toISOString();
        const anonCode = await generateAnonCode(db);
        const inviteCode = generateInviteCode();

        await db.execute(
          `INSERT INTO users (
            id, handle, anon_code, email, password_hash, display_name, headline, bio, location,
            interests, contact_email, contact_website, contact_note, discoverable,
            share_contact, is_admin, is_suspended, invite_code, avatar_color, created_at
          ) VALUES (?, ?, ?, ?, ?, 'Admin', '', '', '', '[]', '', '', '', 0, 0, 1, 0, ?, '#224038', ?)`,
          [userId, handle, anonCode, email, passwordHash, inviteCode, now],
        );
      }

      // Ensure demo @ava is not left as an admin once a private admin exists
      await db.execute(
        "UPDATE users SET is_admin = 0 WHERE handle = 'ava' AND lower(email) != ?",
        [email],
      );

      console.log("Private admin account configured (hidden from Discover; demo admin revoked).");
    } finally {
      db.close();
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error("Failed to create admin:", err instanceof Error ? err.message : err);
  process.exit(1);
});
