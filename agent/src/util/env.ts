/** Set or append `KEY=value` in .env file content. Keeps every other line (and CRLF endings) untouched. */
export function upsertEnvVar(content: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(content)) return content.replace(re, `${key}=${value}`);
  const sep = content.length === 0 || content.endsWith("\n") ? "" : "\n";
  return `${content}${sep}${key}=${value}\n`;
}
