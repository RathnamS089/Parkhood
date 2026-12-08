/** Parse a Postgres tstzrange literal like ["2027-01-10 09:30:00+00","2027-01-10 12:30:00+00"). */
export function parseRange(r: string): { start: string; end: string } | null {
  const m = r.match(/^[[(]"?([^",]+)"?,"?([^")\]]+)"?[)\]]$/);
  if (!m) return null;
  const iso = (s: string) => new Date(s.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00")).toISOString();
  return { start: iso(m[1]), end: iso(m[2]) };
}

/** Parse a tstzmultirange literal into ISO start/end pairs. */
export function parseMultirange(r: string | null): { start: string; end: string }[] {
  if (!r) return [];
  return [...r.matchAll(/[[(]"?[^",]+"?,"?[^")\]]+"?[)\]]/g)].flatMap((m) => {
    const x = parseRange(m[0]);
    return x ? [x] : [];
  });
}
