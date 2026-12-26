# TNV Hub release notes

The Hub temporarily uses [the Vercel production address](https://tnv-hub-official.vercel.app). The separate WordPress website and DNS are unchanged.

## Deployment

- The shared origin in `server/lib/publicDisplay.mjs` supplies the event buttons, email links, QR generators, browser metadata and server previews. Vite inserts the same value into the root HTML. Keep both services in the same repository.
- No new environment variables or scheduler migration are needed. Keep `PORTAL_URL` pointed at the Hub. The original Supabase birthday scheduler already targets Vercel. Supabase Edge functions are deployed separately from Vercel.
- Before switching to a custom domain, verify the Hub routes, APIs, static assets and crawler previews on that domain. Update the shared origin, Edge email templates, portal settings, scheduler and URL tests together.
- Polls use the existing Supabase snapshot store and [conditional write function](server/supabase/migrations/20261218000001_review_membership_payment.sql) under `sync_polls`. There are no new poll tables. The formatter preserves stored times. The display for `20:40 - 01:20` is `8:40 PM - 1:20 AM`. Native time inputs remain locale-dependent.
- Choose **Event polls** on any public event or follow `/events/<id>#polls`. Master admins and legacy admins manage polls and results inside **Event Management → Open & Manage → Event polls**. The former standalone pages redirect to Events. Each poll belongs to one saved event. Hidden events cannot accept votes. Copies start with no polls or votes. New polls default to registered volunteers only and stay closed unless opened. After the first vote, the options, feedback toggle and access mode are fixed to preserve results. The title, description and open state remain editable.
- Registered voting uses the authenticated TNV profile. Open polls ask guests for their name and Indian mobile number. The server checks a per-poll mobile digest and guest browser identifier. Guests who change both can vote again. There is no SMS verification. Each write saves the complete poll snapshot, so monitor storage and contention for high-volume campaigns.
- Duplicates start as editable drafts. The server assigns the ID on save. Registrations, attendance, scanner credentials and completion reports are excluded. Change past dates before saving a future drive.
- Profile links open the existing protected dossier in a new tab. Legacy contact-only records depend on an unambiguous match in the accessible volunteer directory.

## Local verification

- The original 57 offline suites passed with `npm test`. The production build passed with `npm run build:client`.
- The repository has no TypeScript or lint script. Temporary TypeScript 5 checks covered all three client TypeScript files with JavaScript imports enabled. ESLint 9 checked 217 source and test files for JavaScript, JSX and hook errors. No errors were reported. Supabase Edge functions were not executed in Deno.
- Headless Chrome checked matching QR copy and WhatsApp links, canonical and social metadata, an overnight range, copying and saving a completed event with an independent poster, a coordinator profile, and creating, voting, reviewing and closing an open poll at mobile width. No external messages were sent.
- The Chennai road safety campaign starts at 8:40 PM on 31 December 2026 and ends at 1:20 AM on 1 January 2027 (IST).
- Polls support both the warm snapshot wrapper and the array returned by a fresh Supabase read.

## File changes

| File | Change |
| --- | --- |
| `client/index.html` | Add root canonical, Open Graph and Twitter tags with the production logo. |
| `client/src/App.jsx` | Keep canonical and social URLs current on route changes. Redirect old poll bookmarks to Events. |
| `client/src/components/CertificateManager.jsx` | Use the production host for certificate QR codes. |
| `client/src/components/EventDistrict.jsx` | New. Provide a shared high-contrast district badge. |
| `client/src/components/EventQRModal.jsx` | Pass the complete event to the QR, copy, native share and WhatsApp actions. |
| `client/src/components/EventShare.jsx` | Build WhatsApp invitations and event URLs with the shared functions. |
| `client/src/components/Header.jsx` | Remove the standalone Polling link from desktop and mobile navigation. |
| `client/src/components/MemberSearchPicker.jsx` | Link selected and suggested volunteers while keeping selection controls. |
| `client/src/components/OrganiserSearchInput.jsx` | Open admin profiles from coordinator suggestions. |
| `client/src/components/Portal.jsx` | Provide individual announcement checkboxes with profile links. |
| `client/src/components/PortfolioCard.jsx` | Copy public portfolio URLs on the production domain. |
| `client/src/components/SupportInquiryBox.jsx` | Show inquiry timestamps in 12-hour time. |
| `client/src/components/admin/AdminAccess.jsx` | Link names in search, assignment and access lists. |
| `client/src/components/admin/AdminAutoPay.jsx` | Link matching donors in pledge lists, payment history and forms. |
| `client/src/components/admin/AdminCoordinatorDonations.jsx` | Link matching coordinators in the list, history and collection dialogs. |
| `client/src/components/admin/AdminInKindDonations.jsx` | Resolve donor profiles and use the canonical logo in certificates. |
| `client/src/components/admin/AdminSupportDesk.jsx` | Link volunteer ticket owners and identify visitor entries. |
| `client/src/components/admin/AdminVerificationQueues.jsx` | Link queue, confirmation and audit names. Set 12-hour timestamps. |
| `client/src/components/admin/AdminVisitorDonations.jsx` | Link donors and copy production receipt verification URLs. |
| `client/src/components/admin/BirthdayWishes.jsx` | Use the production greeting link and link the member preview. |
| `client/src/components/admin/Directory.jsx` | Link roster names and show call history in 12-hour time. |
| `client/src/components/admin/EmailManagement.jsx` | Link member and donor recipients and use 12-hour timestamps. |
| `client/src/components/admin/EmailStatus.jsx` | Resolve recipients by email and use 12-hour timestamps. |
| `client/src/components/admin/EventManager.jsx` | Manage polls inside event details. Duplicate any event into a fresh draft. Preserve editable content, add tags, highlight districts, show AM/PM previews and link people in rosters, imports, assignments and details. |
| `client/src/components/admin/MemberName.jsx` | New. Link by member ID or unambiguous contact data. Label guest entries. |
| `client/src/components/admin/PaymentReview.jsx` | Open the full profile from the payment dialog. |
| `client/src/components/admin/PollManager.jsx` | New. Create, edit, open, close and review polls with counts, percentages, comments and member links. |
| `client/src/components/admin/ProgrammeMembers.jsx` | Link names in programme assignments. |
| `client/src/components/admin/ProjectManager.jsx` | Link leads and members in lists, edits and details. Format history in 12-hour time. |
| `client/src/components/admin/ReceiptControls.jsx` | Resolve membership receipt names to profiles. |
| `client/src/components/admin/SendMessage.jsx` | Link selected volunteers and recipients. Use 12-hour send times. |
| `client/src/components/admin/TaskManager.jsx` | Link leads, assignees and subtask members. Show 12-hour deadlines. |
| `client/src/components/admin/donations/ui.jsx` | Show donation activity in 12-hour time. |
| `client/src/components/partner/OrgActivitiesTab.jsx` | Format activity timestamps in 12-hour time. |
| `client/src/data/districts.js` | Type zone name and district ID pairs explicitly to fix TypeScript inference. |
| `client/src/lib/emailPresets.js` | Build default calls to action on the production domain. |
| `client/src/lib/eventReportPdf.js` | Use the AM/PM event range in exported reports. |
| `client/src/lib/polls.js` | New. Build event-specific ballot links and provide authenticated poll requests, access labels and option lists. |
| `client/src/lib/publicDisplay.js` | New. Re-export the shared server and client presentation functions. |
| `client/src/pages/Admin.jsx` | Load full authorized profiles, link dashboard and member views, show registration and role details, format timestamps and pass poll permissions to event management. |
| `client/src/pages/AdminQueue.jsx` | Link applicant and follow-up names. |
| `client/src/pages/Dashboard.jsx` | Add event-specific poll links, district badges, AM/PM schedules and canonical certificate links. |
| `client/src/pages/District.jsx` | Add district badges and 12-hour schedules to district listings. |
| `client/src/pages/Events.jsx` | Show event polls, highlight district and title, sync social titles, show AM/PM times and build canonical verification links. |
| `client/src/pages/InstitutionPortfolio.jsx` | Share the production portfolio path without query parameters. |
| `client/src/pages/Landing.jsx` | Show district badges and AM/PM ranges on home cards. |
| `client/src/pages/NgoPortal.jsx` | Generate canonical organisation invitations. |
| `client/src/components/EventPolls.jsx` | New. Provide inline event ballots, guest participation, confirmation and follow-up feedback. |
| `client/src/pages/ScannerDesk.jsx` | Show scanner timestamps, schedule and cutoff in 12-hour time. |
| `client/src/pages/VerifyMember.jsx` | Use 12-hour verification timestamps. |
| `client/src/pages/VolunteerPortfolio.jsx` | Share the production volunteer path without query parameters. |
| `client/src/utils/eventQrGenerator.ts` | Use the same event URL and invitation as WhatsApp. Render clean venues and AM/PM ranges on cards. |
| `client/vite.config.js` | Inject the shared origin into the HTML metadata and allow the shared display module during development. |
| `server/lib/eventOg.js` | Canonicalize crawler metadata and image URLs. Share time, venue and coordinator formatting. |
| `server/lib/publicDisplay.mjs` | New. Pin the production origin. Format 12-hour times, word-boundary previews, venues and all coordinator contacts. |
| `server/lib/publicEvents.js` | Use shared time, coordinator, venue and preview formatting for public summaries. |
| `server/mail/templates.js` | Use canonical portal URLs in mail and direct event paths in organizer messages. |
| `server/routes/polls.js` | New. Scope reads and writes by event ID, authorize management, enforce voter eligibility, validate choices, serialize votes and filter responses from public reads. |
| `server/server.js` | Route poll requests, load scoped profiles, use canonical public links, replace root metadata for event pages, format ticket times and copy stored posters to new unique events. |
| `server/supabase/functions/_shared/email.ts` | Use the production login address in registration mail. |
| `server/supabase/functions/approve_applicant/index.ts` | Use the production login address in approval mail. |
| `server/supabase_bridge.js` | Support filtering the admin queue by one profile ID. |
| `server/test/snapshot_concurrency.test.js` | Check saved votes and feedback privacy after a cold Supabase read. |
| `server/test/pollChecks.js` | New. Exercise event isolation, eligibility, simultaneous votes, duplicate phones and browsers, edits, feedback, privacy and closure. |
| `server/test/public_display.test.js` | New. Test canonical metadata, coordinator text, venue cleanup, preview trimming, midnight, noon and overnight ranges. |
| `server/test/verify_event_management.test.js` | Check canonical mail links, independent drafts, empty rosters, scoped profiles and poll behavior. |
| `server/test/verify_member_qr.test.js` | Verify the longer production URL with the corresponding version 5 QR matrix. |
| `RELEASE_NOTES.md` | New. Document deployment, verification and file changes. |
