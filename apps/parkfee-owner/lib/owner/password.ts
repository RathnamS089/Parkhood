// Matches the minimum length and character classes in Parkhood's Supabase Auth configuration.
export function newPasswordIssue(password: string) {
  const bytes = new TextEncoder().encode(password).length;
  if (password.length < 10) return "Use at least 10 characters.";
  if (bytes > 72) return "Use at most 72 bytes.";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return "Use uppercase and lowercase letters and a number.";
  }
  return null;
}
