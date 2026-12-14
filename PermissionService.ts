export type Permissions = {
  microphone: boolean;
  files: boolean;
  folders: boolean;
  share: boolean;
  search: boolean;
  websites: boolean;
};
export const NO_PERMISSIONS: Permissions = {
  microphone: false,
  files: false,
  folders: false,
  share: false,
  search: false,
  websites: false,
};
export function safeWebsite(value: string) {
  const u = new URL(value.includes("://") ? value : `https://${value}`);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
    throw new Error("Only ordinary HTTP or HTTPS websites can be opened.");
  return u.href;
}
export async function readSharedFiles(files: File[]): Promise<string> {
  if (files.length > 30) throw new Error("Select up to 30 files at a time.");
  let total = 0;
  const contents: string[] = [];
  for (const f of files) {
    total += f.size;
    if (total > 30000)
      throw new Error("Select text files totaling less than 30 KB.");
    if (
      !/\.(txt|md|csv|ts|tsx|js|jsx|json|html|css|py|yaml|yml|xml|log)$/i.test(
        f.name,
      )
    )
      throw new Error(
        `${f.name}: select plain text, code, CSV or Markdown files. PDF and Office documents need text extraction first.`,
      );
    contents.push(`FILE: ${f.name}\n${await f.text()}`);
  }
  return contents.join("\n\n");
}
