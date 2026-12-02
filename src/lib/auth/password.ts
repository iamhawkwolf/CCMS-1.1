// What counts as an acceptable new password. Length is the rule that matters; the short list only stops the
// passwords that are tried first. Used by reset, change-password and invitation.
export const MIN_PASSWORD_LENGTH = 8;

const COMMON = new Set(["password", "password1", "password123", "12345678", "123456789", "1234567890", "qwertyui", "qwerty123", "iloveyou", "admin123", "welcome1", "letmein1", "abcd1234", "11111111", "00000000", "passw0rd", "banyanroot"]);

export function checkPassword(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password needs at least ${MIN_PASSWORD_LENGTH} characters`;
  if (password.length > 200) return "Password is too long";
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "That password is too common. Choose something less guessable.";
  if (email && (lower === email.toLowerCase() || lower === email.split("@")[0]!.toLowerCase())) return "The password cannot be your email";
  if (/^(.)\1+$/.test(password)) return "Use more than one repeated character";
  return null;
}
