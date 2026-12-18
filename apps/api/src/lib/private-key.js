export function normalizePrivateKey(value) {
  const trimmed = value.trim();
  const unquoted = trimmed.replace(/^(['"])([\s\S]*)\1,?$/, '$2');
  return unquoted.replace(/\\n/g, '\n').trim();
}
