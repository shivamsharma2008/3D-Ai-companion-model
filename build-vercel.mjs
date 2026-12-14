import { cp, mkdir, readdir, unlink } from "node:fs/promises";
import path from "node:path";
// Only remove stale generated files directly inside the known public/build directory.
const destination = path.resolve("public/build");
if (destination !== path.join(process.cwd(), "public", "build"))
  throw new Error("Unexpected build directory");
await mkdir(destination, { recursive: true });
const current = new Set(await readdir("dist/build"));
for (const entry of await readdir(destination, { withFileTypes: true }))
  if (entry.isFile() && !current.has(entry.name))
    await unlink(path.join(destination, entry.name));
await cp("dist/index.html", "public/index.html");
await cp("dist/build", destination, { recursive: true });
