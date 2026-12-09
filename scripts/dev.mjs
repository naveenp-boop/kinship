import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const children = [];

function launch(name, command, args) {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: isWin,
  });
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${name}] exited with code ${code}`);
      shutdown(code);
    }
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

launch("server", "node", ["--watch", "--experimental-strip-types", "server/index.ts"]);
launch("vite", isWin ? "npx.cmd" : "npx", ["vite"]);
