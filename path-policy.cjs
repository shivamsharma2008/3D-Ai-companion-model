const path = require("node:path");
const fs = require("node:fs/promises");
function isWithin(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === "" ||
    (!relative.startsWith(".." + path.sep) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}
async function authorizedPath(roots, requested, allowNew = false) {
  if (typeof requested !== "string" || !path.isAbsolute(requested))
    throw new Error("Use an absolute path inside a selected folder.");
  let real;
  try {
    real = await fs.realpath(requested);
  } catch (e) {
    if (!allowNew || e.code !== "ENOENT") throw e;
    real = path.join(
      await fs.realpath(path.dirname(requested)),
      path.basename(requested),
    );
  }
  if (!roots.some((root) => isWithin(root, real)))
    throw new Error("This path is outside your authorized folders.");
  return real;
}
module.exports = { isWithin, authorizedPath };
