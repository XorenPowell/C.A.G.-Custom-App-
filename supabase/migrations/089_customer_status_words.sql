-- =====================================================================
-- 089 — plain words for the customer on a new request
--
-- A new request showed the customer the staff word "Pending review".
-- They now see "Request sent". Only changes a label that is still the
-- old default, so a wording the Local Admin chose is kept.
-- Safe to re-run.
-- =====================================================================
update job_statuses set customer_label = 'Request sent'
 where code = 'Pending review' and customer_label = 'Pending review';
