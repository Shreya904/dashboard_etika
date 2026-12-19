# Etika Bikes CMS

> Modern, localized CMS for Etika Bikes, built with [Payload CMS](https://payloadcms.com/) and Next.js.

## Features

- **Collections:**
  - Bicycles (fully localized, rich detail pages)
  - Tours (localized tour catalogue)
  - Bookings (website booking records)
  - Blog Posts (localized, SEO-ready)
  - Media (image/video uploads via GridFS)
  - Contact Submissions (secure, admin-only)
  - Users (admin/editor roles)
- **Locales:** Spanish (`es`), English (`en`), Catalan (`ca`)
- **Access Control:**
  - Public: Read published/under-construction bicycles, published blog posts, all media, submit contact forms and create booking records
  - Editor: Manage bicycles, blog posts, media
  - Admin: Full access, including users, contact submissions, and booking records
- **Custom Endpoints:** Localized bicycle API, secure contact form endpoint
- **Validation:** Conditional field requirements, per-locale slug uniqueness, SEO completeness, and more
- **Revalidation:** Webhook triggers for publish/unpublish events
- **Bot Protection:** Honeypot and IP rate limiting on contact form

---

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Copy and configure environment:**
   ```bash
   copy .env.example .env
   ```
   Set these in `.env`:
   - `PAYLOAD_SECRET`
   - `PAYLOAD_PUBLIC_SERVER_URL`
   - `MONGODB_URI` (MongoDB connection string)
3. **Run the CMS:**
   ```bash
   npm run dev
   ```

---

## API Overview

See [docs/api-endpoints.md](docs/api-endpoints.md) for full details and request/response samples.

### Authentication

- JWT-based, via `/api/users/login` (see docs for usage)

### Bicycles

- `GET /api/bicycles?locale=es|en|ca&slug=...` — Get a localized bicycle by slug
- `GET /api/bicycles?locale=es|en|ca&status=published` — List bicycles (published/under-construction)
- `POST /api/bicycles` — Create (editor/admin)
- `PATCH /api/bicycles/:id` — Update (editor/admin)
- `DELETE /api/bicycles/:id` — Delete (editor/admin)

### Blog Posts

- `GET /api/blogPosts?locale=es|en|ca` — List published blog posts
- `POST /api/blogPosts` — Create (editor/admin)
- `PATCH /api/blogPosts/:id` — Update (editor/admin)
- `DELETE /api/blogPosts/:id` — Delete (editor/admin)

### Media

- `GET /api/media` — List all media
- `POST /api/media` — Upload (editor/admin)
- `GET /api/media-file?id=...` — Serve binary file (public)

### Contact Submissions

- `POST /api/contact-submissions` — Public form submission (rate-limited, honeypot)
- `GET /api/contactSubmissions` — Admin only

### Bookings

- `POST /api/booking-submissions` — Create a booking record from a trusted frontend server
- `GET /api/bookings` — Admin only

Existing tour records remain in their current `bookableTours` database collection and appear in the admin as **Tours**.

Set `BOOKING_SUBMISSION_SECRET` to the same long, random value in the CMS and frontend server environments. The frontend server sends it as a Bearer token when forwarding a successful booking to `/api/booking-submissions`; never send it to the browser. Direct creation through the standard `/api/bookings` endpoint and the CMS is disabled.

---

## Collections & Field Requirements

### Bicycles

- **Status:** `draft` | `published` | `under-construction`
- **Localization:** All main fields (title, slug, description, SEO, etc.)
- **Conditional validation:**
  - Under-construction: At least one localized title, plus category and model name
  - Published: All fields complete for all locales (except SEO for prototypes)
  - Slug: Unique per locale
- **Media:** Hero image (with localized alt), gallery, GridFS storage
- **SEO:** Localized meta title, description, keywords (required to publish, except for prototypes)

### Blog Posts

- **Status:** `draft` | `published`
- **Localization:** Title, slug, excerpt, content, SEO, cover image alt
- **SEO:** Localized meta title/description required to publish
- **Tags:** Array of strings

### Media

- **Upload:** Images/videos, stored in MongoDB GridFS
- **Fields:** Filename, type, alt text (localized)

### Contact Submissions

- **Fields:** Name, email, message, locale, consent (required), phone/subject/sourcePage (optional)
- **Admin-only:** All CRUD except public form submission
- **Status:** `new` | `in-progress` | `resolved` | `spam`

### Users

- **Roles:** `admin`, `editor`
- **Auth:** JWT login, refresh, logout

---

## Frontend Integration

- Use helpers in `lib/cms/` (e.g., `bicycles.ts`, `contact.ts`) for Next.js app router integration.
- All API endpoints return JSON.
- Localized fields are projected for frontend consumption.

---

## Revalidation & Webhooks

- Set `REVALIDATE_WEBHOOK_URL` and `REVALIDATE_WEBHOOK_SECRET` in `.env` to enable publish/unpublish webhooks for static site revalidation.

---

## Notes

- All collections auto-include `id`, `createdAt`, `updatedAt`.
- All validation is enforced by hooks, not just schema flags.
- See [docs/api-endpoints.md](docs/api-endpoints.md) for full API and field reference.
