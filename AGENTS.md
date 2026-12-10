# Project architecture rules

- Lead outreach performance uses inbound message rows as reply truth; outbound response flags are supporting attribution only, because inbound capture is the auditable customer action.
- Automated WhatsApp runs remain capped at one follow-up per lead per 24 hours and must stop after a clear negative reply, preventing repeated unwanted contact.

- Lead-to-deal progression is stored separately from broad lead status, because commercial stage dates and next actions require their own auditable lifecycle.
- Signed-out kiosk review confirmations pass through a validating edge function; the elevated database action is service-role-only to protect customer records.
- Kiosk WhatsApp messages use approved rating-specific templates with no business-initiated plain-text fallback, preserving review gating and delivery reliability.
- Website gallery copies remain in private storage and are exposed publicly only through short-lived signed URLs, preventing permanent direct file access.
- Product bulk upload merges on code within the same category name (reviving soft-deleted or suffixed rows); the same code in another category stays a separate listing, because price lists list items in several categories at different prices.
- GeM imports use a service-role-only atomic database function that refreshes scraped fields but preserves workflow fields; assignments reference existing staff profiles and must target admins, keeping managed auth tables unmodified.
- Action-queue sales outcomes and service reschedules use database functions with an audit log tied to existing profiles, because date limits and ownership checks must run on the server.
- Queue alerts share pure action-queue, visit-target and IST calculations in the edge shared directory, because scheduled decisions must use the same rules and month boundaries.
