/**
 * Spots messages that look like they contain a secret (password, one-time code,
 * card or social security number), so they aren't sent to the AI or kept.
 */
export function looksLikeSecret(text: string): boolean {
  const t = text.normalize("NFKC");
  return (
    // "password is X", "pw: X", "my login is X / Y"
    /\b(password|passwort|passcode|pass ?word|pass|pwd|pw|pin)\b\s*(is|was|=|:|-)\s*\S+/i.test(t) ||
    /\b(login|username)\b[^.\n]{0,40}\b(and|\/|,)\s*\S+\s*(is|=|:)?\s*\S{6,}/i.test(t) ||
    // "code is 123456", "OTP 482913"
    /\b(code|otp|2fa|verification)\b[^\d\n]{0,20}\d{4,8}\b/i.test(t) ||
    // Card numbers (13–19 digits, spaces or dashes allowed)
    /\b(?:\d[ -]?){13,19}\b/.test(t) ||
    // US social security number
    /\b\d{3}-\d{2}-\d{4}\b/.test(t)
  );
}

export const SECRET_WARNING =
  "It looks like your message has a password, code or card number in it, so I didn't send it anywhere or keep it. Please don't share these: DABR never needs your passwords. For access, the step shows how to invite our email as a user instead. If you've already shared this password anywhere, it's safest to change it.";
