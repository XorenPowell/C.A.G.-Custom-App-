-- =====================================================================
-- 090 — the customer agreement, version 1
--
-- accept_quote (063) asks the customer to sign the customer agreement,
-- but only when an agreement text exists, and none did, so quotes were
-- accepted with nothing signed. This adds the first customer agreement.
-- From now on a customer signs it (typing their full name) on their first
-- Accept; it then shows under Account > My agreements.
-- A later wording is a new row with a new version and date.
-- Safe to re-run.
-- =====================================================================

insert into agreement_texts (kind, version, body, effective_from)
values ('customer', '2026-12-03', $agr$
Customer Service Agreement

This agreement is between you, the customer, and Call A Guy Chicago. It covers every job you book with us. By signing, you agree to it.

1. The service
Call A Guy Chicago arranges local crews for moving, assembly, junk haul, cleaning and similar jobs. The people who do the work are independent contractors, not our employees. We set up the job, send the quote, coordinate the crew and take payment.

2. Your quote
Each quote is either a flat price or an hourly estimate. On a flat price, you pay the price quoted for the work described. On an hourly job, the final bill follows the actual time the crew works, timed in the app, with any minimum shown on the quote. If the job turns out bigger or different than described, we will tell you before doing extra work, and the price may change.

3. Deposit and payment
We may ask for a deposit to book your job. The balance is due when the job is done. Payments are made through Square. You never pay the crew directly on site.

4. Changes and cancellations
Tell us as soon as possible if you need to change or cancel. If you cancel close to the arrival time, or the crew cannot do the job because of something on your side, you may lose your deposit or be charged for the crew's time, as shown on your quote.

5. What we need from you
Describe the job accurately. Make sure the crew can get in, park and reach the items, including elevators or building rules. Be there, or have someone there for you. Do not ask the crew to move anything illegal, hazardous or unsafe; they may refuse any item they believe is unsafe.

6. Damage and claims
Tell us about any damage within 48 hours, with photos, using Report damage in the app. We review every claim. We are not responsible for damage that was already there, for items you packed yourself, or for furniture that is not built to be moved assembled, such as particle board. To the extent the law allows, our responsibility for any job is limited to the amount you paid for that job.

7. Photos and records
Crews take photos at the job to show its condition before and after. We keep these and the job's timeline as the record of the work.

8. Text messages
Text messages are optional and only sent if you opt in. You can reply STOP at any time.

9. General
Illinois law applies to this agreement. If any part of it cannot be enforced, the rest still applies. Questions: contact@callaguychicago.com.
$agr$, date '2026-12-03')
on conflict (kind, version) do nothing;
