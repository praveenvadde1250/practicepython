// Masks secret values in any text the framework writes (step titles, errors, logs).
// Secret values come from environment variables named in VTS_SECRET_VARS (comma-separated).

export function secretValues(): string[] {
  return (process.env.VTS_SECRET_VARS ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => process.env[n] ?? '')
    .filter((v) => v.length >= 3);
}

export function redact(text: string, secrets: string[] = secretValues()): string {
  let out = text;
  for (const s of secrets) out = out.split(s).join('••••');
  return out;
}
