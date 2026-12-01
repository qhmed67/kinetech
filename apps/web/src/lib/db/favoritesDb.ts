import { supabase } from "./client";

/**
 * Favorited lesson indexes (videos.sort_order) of one course.
 * null when the favorites migration is not applied on the database yet — the
 * UI hides the control instead of offering a button that cannot save.
 */
export async function favoriteLessonIndexes(slug: string): Promise<number[] | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("favorite_lesson_indexes", { p_course_slug: slug });
  if (error) return null;
  const list = (data ?? []) as (number | null)[];
  return list.filter((n): n is number => typeof n === "number");
}

/** Save or clear the favorite mark of one lesson. */
export async function setLessonFavorite(videoId: string, on: boolean): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("supabase-not-configured");
  const { error } = await sb.rpc("set_lesson_favorite", { p_video: videoId, p_favorite: on });
  if (error) throw error;
}
