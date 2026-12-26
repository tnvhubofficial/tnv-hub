What this repo does: TNV Hub registers volunteers and manages interviews, appointments, payments, events and member services. I assumed multiple district admins review applicants while volunteers use the site and scheduled jobs run. This was a local review, with the deepest checks on interview and appointment data.

## Must fix

1. **Approval ran before scores were saved** (client/src/pages/Admin.jsx L1031–1088, L4840–4900)
   - **What this is** — An admin issues a TNV ID after the interview.
   - **Problem** — The appointment tab submitted an empty or edited sheet without saving it. A server rejection appeared twice. The screenshot alone cannot tell whether marks were entered.
   - **Fix** — Show progress and a link to the scoresheet. Require 16 active marks, save edits first and report a failure once. Only show success with a returned ID.
   - **If we skip it** — A new interview fails or an old set of marks gets used.

2. **Failed reads looked like unused forms** (server/supabase_bridge.js L970–976 and L1026–1030, server/server.js L7603–7700)
   - **What this is** — The form loads the question bank and saved marks.
   - **Problem** — A database failure returned empty scores or local questions. A failed database write could fall back to temporary memory in local mode.
   - **Fix** — Return a failure when a configured database fails. Disable edits until reads succeed and provide retry.
   - **If we skip it** — An interviewer can replace existing answers or believe a temporary save was permanent.

3. **The selected wing and remarks were lost** (server/server.js L7743–7774, server/supabase_bridge.js L1060–1070)
   - **What this is** — The form sends a wing name and an executive note.
   - **Problem** — Converting Social Action Wing into a number yielded no ID. The server ignored the note.
   - **Fix** — Resolve the name against the wings table and store remarks with the verification in one database transaction. Numeric wing IDs remain supported.
   - **If we skip it** — A member can land in the default wing and the note disappears.

4. **A late reply could change the next profile** (client/src/pages/Admin.jsx L809–855 and L962–1088)
   - **What this is** — Admins can close one panel and immediately open another.
   - **Problem** — A slow approval or identity lookup for A could update B. Remarks also survived a change of applicant.
   - **Fix** — Ignore old replies after a switch or close. Clear the note and prevent editing while saving.
   - **If we skip it** — An admin could see another person's details or ID under the wrong name.

5. **The interview bank lacked the admin check** (server/server.js L7603–7619, client/src/lib/adminService.js L43–46)
   - **What this is** — The bank includes evaluator hints intended for admins.
   - **Problem** — The read route did not check the caller before retrieving the bank.
   - **Fix** — Send the session token and require the same admin roles as the scores route.
   - **If we skip it** — Interview guidance is visible outside the admin area.

6. **Historical marks could block a complete interview** (client/src/lib/interviewSheet.mjs L1–12, server/server.js L7674–7687)
   - **What this is** — Completion depends on which questions are active.
   - **Problem** — Sixteen valid marks and one inactive mark counted as 17. A malformed question ID in a one-element array also passed server conversion.
   - **Fix** — Count only valid active marks. Reject malformed and repeated IDs and preserve zero marks.
   - **If we skip it** — A complete sheet can be impossible to save.

7. **A brief file lock could fail a local save** (server/supabase_bridge.js L1291–1317)
   - **What this is** — Offline tasks and events replace a local file when saved.
   - **Problem** — A single busy-file error stopped the write and left the temporary copy behind. A subtask test returned 503 once, but its underlying error was unavailable.
   - **Fix** — Retry temporary locks up to three times. Check for a newer in-process save before each attempt and remove abandoned copies. The new test simulates contention.
   - **If we skip it** — An admin may need to repeat a local update.

## Should fix

8. **Tests checked a different scoring rule** (server/test/interview_scoring.test.js L1–29, server/test/partb_frontend_e2e.test.js L298–375)
   - **What this is** — Tests checked separate copies of the old ten-question rule.
   - **Problem** — A broken production calculation could pass both copies.
   - **Fix** — Test the actual form calculation and check missing IDs, the total, and wing in the API flow. Removed the duplicate simulation.
   - **If we skip it** — A regression could block approval without a failing test.

Verdict: All eight findings addressed locally. Production migration 20261226205103_appointment_details.sql was applied and verified before release. The function uses existing caller permissions. Previously discarded remarks cannot be recovered from these changes.

Lean: -52 lines, -0 dependencies possible. The redundant approval simulation has been removed.

Not checked: Live Supabase data and permissions, production mail or payment providers, real multi-admin load, deployment and individual review of every route, legacy migration, PDF template, asset or test. Reviewed project configuration, dependencies, entry points and selected registration, session, payment, queue and scheduled mail paths. The test runner excludes verify_all_donation_features.test.js.
