// Removes dist/ so `tsc` output never carries files from deleted sources.
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
rmSync(dist, { recursive: true, force: true });
