-- Instructor photo, so a course page can show a face instead of the
-- initial letter. External URLs only, matching the course photo columns.
alter table instructors add column if not exists photo_url text;
