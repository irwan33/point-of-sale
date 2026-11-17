export function createIdempotencyKey(prefix = 'ik'): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  const value =
    typeof randomUUID === 'function'
      ? randomUUID.call(globalThis.crypto)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  return `${prefix}_${value}`;
}

export function createRandomToken(bytes = 16): string {
  const values = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(values);

  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}
