-- Bulk actions originally modelled only one kind of selection: "everything matching the
-- filter, minus a few exclusions". Explicitly ticking N rows is a different thing, and
-- squeezing it into `excluded_ids` inverted the meaning — ticking 2 rows approved
-- everything except those 2.
--
-- The selection mode is now explicit, and each mode has its own id list.
ALTER TABLE bulk_actions
  ADD COLUMN mode ENUM('all_matching','explicit') NOT NULL DEFAULT 'all_matching' AFTER action,
  ADD COLUMN included_ids JSON NULL AFTER excluded_ids;
