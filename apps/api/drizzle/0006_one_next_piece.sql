-- A split series is continued by at most one other (ADR v0.3b). Every row so far has
-- no earlier one, and NULLs never clash in a unique constraint.
ALTER TABLE "series" ADD CONSTRAINT "series_previous_series_id_unique" UNIQUE("previous_series_id");