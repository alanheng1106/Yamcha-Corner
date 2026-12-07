// Maps raw Supabase/Postgres errors to user-friendly copy so database
// jargon (constraint names, table names, error codes) never reaches the UI.
type DbLikeError = { message?: string; code?: string } | null | undefined;

export function friendlyDbError(error: DbLikeError, fallback: string): string {
  if (!error) return fallback;
  const message = error.message ?? "";
  const code = error.code ?? "";

  // Foreign key violations (23503): the row is referenced elsewhere
  if (code === "23503" || /foreign key constraint/i.test(message)) {
    if (/food_waste_records/i.test(message))
      return "This ingredient is used in food waste records. Delete those records first.";
    return "This item is still referenced by other records. Remove those first.";
  }
  // Unique violations (23505)
  if (code === "23505" || /duplicate key value/i.test(message)) {
    return "An identical record already exists.";
  }
  // Check violations (23514)
  if (code === "23514" || /check constraint/i.test(message)) {
    return "One of the values is outside the allowed range.";
  }
  // Permission denied (42501)
  if (code === "42501" || /permission denied|row-level security/i.test(message)) {
    return "You don't have permission to do that.";
  }
  // Network / auth failures
  if (/fetch failed|network|Failed to fetch/i.test(message)) {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (/JWT|invalid token|Unauthorized/i.test(message)) {
    return "Your session has expired. Please sign in again.";
  }
  return fallback;
}
