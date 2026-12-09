import fs from "node:fs";
import { createServerApp } from "./app.ts";

if (fs.existsSync(".env")) {
  process.loadEnvFile(".env");
}

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";
const dbPath = process.env.DB_PATH || undefined;
const trustProxy = process.env.TRUST_PROXY === "true";
const seedDemo =
  process.env.SEED_DEMO !== undefined
    ? process.env.SEED_DEMO === "true"
    : process.env.NODE_ENV !== "production";

const { server, closeDb } = createServerApp({
  dbPath,
  trustProxy,
  seedDemo,
});

server.listen(port, host, () => {
  console.log(`Kinship server listening on http://${host}:${port}`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error("Forced shutdown after timeout.");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async (err) => {
    try {
      await closeDb();
    } catch (closeErr) {
      console.error("Error closing database:", closeErr);
    }
    clearTimeout(forceTimer);
    if (err) {
      console.error("Error closing HTTP server:", err);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
