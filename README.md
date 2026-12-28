# Watten Power Ltd — Sales CRM & Job Management Platform

A working web app prototype of the platform in the workflow diagram: a browser
front end talking to an Express REST API backed by MongoDB.

```
client/          React + Vite web app (the browser UI)
server/          Express REST API + Mongoose models
  src/models/    MongoDB collections
  src/routes/    API endpoints
  src/seed.js    Demo data matching the sample screens
```

## Running it

You need Node.js and a MongoDB server running locally.

```bash
npm run install:all     # install root, server and client dependencies
npm run seed            # load the demo data (safe to re-run; it resets everything)
npm run dev             # start both the API and the web app
```

- Web app: **http://localhost:5273**
- API: **http://localhost:4000/api**

`npm run seed` creates demo accounts (`david@` admin, `sarah@` sales, `mike@`
engineer, `fiona@` finance, all `@wattenpower.co.uk`) and prints their password
once at the end. It's random each run; set `SEED_PASSWORD` in `server/.env` to
choose one. The seed refuses to run when `NODE_ENV=production`.

On a fresh database with no seed, the first account created at `/signup`
becomes the admin.

Settings live in `server/.env` (git-ignored). Copy `server/.env.example` to
`server/.env`, then set `JWT_SECRET` to a random value of your own:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

```
MONGODB_URI=mongodb://127.0.0.1:27017/watten_power
PORT=4000
JWT_SECRET=<paste the generated value>
CORS_ALLOWED_ORIGINS=http://localhost:5273
```

The API refuses to start if `JWT_SECRET` is missing, shorter than 32 bytes, or
a placeholder such as `dev-secret`. Run the server tests with `npm --prefix server test`.

> The web app runs on port **5273** rather than Vite's default 5173, because
> another project on this machine already uses that origin and its cached
> service worker will serve the wrong app.

## Run with Docker

Two containers from one `docker-compose.yml`:

- **web** — nginx serving the built React app on **http://localhost:8080**, and
  forwarding `/api` (including the live message stream) to the API.
- **api** — the Express server. It is not published on its own port; only
  `web` talks to it.

MongoDB is **not** in Docker: the API connects to your existing database.

```bash
cp docker.env.example docker.env   # then fill in JWT_SECRET (and MONGODB_URI if needed)
docker compose up -d --build       # build and start both containers
docker compose ps                  # api should say "healthy"
docker compose logs -f api         # look for "[db] connected to ..."
docker compose down                # stop and remove the containers (data stays in MongoDB)
```

`docker.env` holds secrets and is git-ignored. `docker.env.example` shows every
setting. `NODE_ENV=production`, `PORT` and `TRUST_PROXY=1` (so the API sees
visitors' real IPs behind nginx) are set in `docker-compose.yml`.

**Reaching MongoDB on this machine:** `MONGODB_URI` uses
`mongodb://host.docker.internal:27017/...`, which is this computer as seen from
a container. With Docker Desktop that works out of the box. On a Linux server,
MongoDB must also listen on the Docker bridge address (`net.bindIp` in
`mongod.conf`) — or use a hosted database such as MongoDB Atlas.

**Mock data:** `docker compose run --rm -e NODE_ENV=development api node src/seedMock.js`
(adds the 50 mock installations; `--clear` removes them). The full `seed.js`
wipes the database, so it refuses to run in production mode.

## Deploying

Set these environment variables on the server. Never reuse the development
values, and give each environment (staging, production) its own secret.

| Variable | Required | Notes |
|----------|----------|-------|
| `NODE_ENV` | yes | `production` -- turns on the strict checks below. |
| `JWT_SECRET` | yes | At least 32 bytes of random data (see the command above). Changing it signs everyone out. |
| `CORS_ALLOWED_ORIGINS` | yes in production | Comma-separated exact origins that may call the API from a browser, e.g. `https://app.wattenpower.co.uk`. No `*`, no paths or trailing slashes. |
| `MONGODB_URI` | yes | The production database. |
| `PORT` | no | Defaults to 4000. |

The API checks `JWT_SECRET` and `CORS_ALLOWED_ORIGINS` before connecting to the
database and exits with a clear message if either is wrong. Login tokens are
HS256-signed, expire after 7 days, and tokens using any other algorithm
(including `none`) are rejected.

## The screens

Every screen from the sample design is built and wired to the database.

| # | Screen | Route |
|---|--------|-------|
| 1 | Login / Sign In | `/login` |
| 2 | Dashboard (Overview) | `/` |
| 3 | Clients | `/clients` |
| 4 | Client Details | `/clients/:id` |
| 5 | Website Lead Capture | `/lead-capture` (public) and `/leads` (staff) |
| 6 | Quotation List | `/quotations` |
| 7 | Create Quotation | `/quotations/new` |
| 8 | Quotation Details | `/quotations/:id` |
| 9 | Installations List | `/installations` |
| 10 | Installation Details | `/installations/:id` |
| 11 | Installation Certification | `/installations/:id/certification` |
| 12 | Post-Install Support / Warranty | `/support` |
| 13 | OLEV Grant Submission | `/grants` and `/grants/:id` |
| 14 | Compliance Hub | `/compliance` |
| 15 | Stock & Inventory | `/stock` |
| 16 | Vans & Tools Management | `/vans` |

Plus `/engineers`, `/documents`, `/reports` and `/settings` from the sidebar.

## How the workflow is enforced in code

The diagram is not just decoration — the arrows between boxes are real actions:

- **Website form → CRM.** `/lead-capture` posts to a public endpoint, so a
  prospective customer can submit without an account. Staff then convert the
  enquiry into a client record with one click.
- **Quote accepted → job created.** Accepting a quotation automatically creates
  the installation, links it back to the quote, and ticks off "survey completed"
  and "quotation accepted" on the progress panel. This is the hand-off from the
  sales side of the diagram to the technical side.
- **DNO notification.** A one-click action on the installation's Compliance tab,
  recording that the local electricity network operator was told.
- **Certification closes the job.** Saving the electrical certificate as complete
  sets the installation to Completed and ticks testing and handover.
- **Grant claims are guarded.** A claim will not submit without customer consent,
  the invoice, proof of payment and the EIC certificate — the API rejects it and
  says exactly what is missing, because an incomplete claim gets refused.
- **Compliance status is derived, never typed.** Certificates and calibrations
  are labelled Valid / Expiring Soon / Expired from their expiry date, so the
  Compliance Hub can never show a stale label.

## API reference

All endpoints are under `/api` and need a bearer token except where noted.

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/auth/login` | Sign in, returns a token (no auth) |
| GET | `/auth/me` | Current user |
| POST | `/public/leads` | Website enquiry (no auth) |
| GET | `/dashboard` | Stat tiles, recent activity, upcoming installs |
| GET | `/dashboard/reports` | Aggregates for the reports page |
| GET/POST/PUT/DELETE | `/clients`, `/leads`, `/quotations`, `/installations`, `/tickets`, `/grants`, `/engineers`, `/compliance`, `/documents`, `/stock`, `/vans`, `/tools` | Standard record handling |
| GET | `/clients/:id/summary` | A client's quotes, jobs and tickets |
| POST | `/leads/:id/convert` | Turn an enquiry into a client |
| POST | `/quotations/:id/send`, `/accept`, `/decline` | Move a quote along |
| POST | `/installations/:id/dno-notify` | Record the DNO notification |
| GET/POST | `/installations/:id/certification` | The electrical certificate |
| POST | `/grants/:id/submit` | Submit the OLEV claim |
| GET/POST/PUT/DELETE | `/works-orders` | Works orders: list (`?type=`), draft for a job (`type`: installation or scaffolding), edit, delete a draft |
| GET | `/works-orders/:id/document` | The works order as a Word file, or `?format=pdf` for a PDF |
| POST | `/works-orders/:id/send`, `/accept`, `/revise`, `/cancel`, `/fill`, `/design` | Email it through Gmail (signed by the sender on first issue), record a signed paper copy, revise, cancel, fill blanks from the job, retake the system design |
| POST/DELETE | `/works-orders/:id/sign`, POST `/sign-in-person` | Sign or unsign a draft for Watten Power; the subcontractor signs in person (accepts it) |
| GET/POST | `/public/works-orders/:token`, `/document`, `/sign` | No sign-in: the subcontractor's signing link. View, download as PDF, and sign to accept (rate limited) |
| GET | `/easy-pv/status` | Whether Easy-PV is set up |
| POST | `/easy-pv/projects/list` | Easy-PV projects created between `start` and `end` |
| POST/GET/PUT | `/easy-pv/projects`, `/easy-pv/projects/:id` | Create, read, update an Easy-PV project |
| POST | `/easy-pv/projects/:id/archive` | Archive it in Easy-PV |
| GET | `/easy-pv/projects/:id/forms`, `/forms/:form` | Its forms |
| GET | `/easy-pv/files?type=&id=`, `/easy-pv/files/file?...` | Its files (streamed through) |
| POST/PUT/DELETE | `/easy-pv/leads/fetch`, `/easy-pv/leads`, `/easy-pv/leads/:id` | Easy-PV's leads |
| POST | `/easy-pv/from-lead/:id` | Send a website lead to Easy-PV |

Every list endpoint supports `?q=` search, status filters, and `?page=&limit=`.

### Easy-PV

The Easy-PV page (Sales > Easy-PV Designs) needs `EASYPV_API_KEY` and
`EASYPV_USER_EMAIL` in `server/.env` (or `docker.env`). The key stays on the
server; the browser only calls `/api/easy-pv`. Listing projects needs a CRM
key. Unarchive, soft/hard delete and Easy-PV's internal file endpoints need a
signed-in Easy-PV browser session rather than an API key, so do those in
Easy-PV itself.

**Modern proposal** (Easy-PV page, and "Modern version" on a project's
proposal) rebuilds an Easy-PV customer proposal PDF in our own style. The PDF
is read in the browser (`client/src/reports/easyPvProposal.js`, pdf.js) and the
new one drawn with jsPDF (`modernProposal.js`) in Montserrat
(`client/public/fonts`, SIL Open Font Licence). Nothing is uploaded. If
Easy-PV changes its proposal layout, update the parser and its fixtures in
`client/test/fixtures`.

### Works orders and Gmail

Accepting a quotation drafts a works order for its job (Jobs > Works Orders).
Choose the subcontractor, fill in the price and dates, and send it: they get
`docs/Works_Order_Template_-_Watten_Power.docx` filled in, by email. The copy
the server fills in, `server/src/templates/works-order.docx`, has `{{markers}}`
in its blank cells. The fields are listed in `server/src/worksOrder.js`.
"System and products" follows the job's system design while the order is a
draft, except for details typed in by hand.

Once the subcontractor has accepted an installation works order, its "Work
progress" card moves it on: **In Progress**, then **Completed**, each with its
date, and each can be undone (`POST /works-orders/:id/work`). The job's own
status and progress steps don't change with it.

**Scaffolding works orders.** On an installation, the Works orders card has
"+ Subcontractor works order" and "+ Scaffolding works order". A scaffolding
one uses `docs/Scaffolding_Works_Order_Template_-_Watten_Power.docx`
(`server/src/templates/scaffolding-works-order.docx`). It can only go to a
subcontractor with the Scaffolding trade, and it starts with the job's scaffolder
and dates from the Scaffolding panel. Each scaffolder's **Scaffolding details**
(Operations > Scaffolders > Edit: what they put up, NASC / TG20 / bespoke design,
standard hire period, hire extension and alterations rates, notice, price guide)
fill in the order's rates when they're chosen. Issuing it books the job's scaffolding with
that scaffolder, unless a different one is already booked. Signing works the same
way, in section 8. Once it's accepted, its "Scaffold hire" card moves it on:
**Hired** (the scaffold is up), **Pending removal** (we've asked for it to be
struck, optionally by email to the scaffolder) and **Removed**, each with its date
(`POST /works-orders/:id/hire`). The job's scaffolding status follows (Up,
Removed), and changing that status in the job's Scaffolding panel moves the
works order the same way.

**PDF.** "Download PDF" (on the works order page and the signing page) turns
the filled-in Word file into a PDF with LibreOffice, so it matches the
template. The Docker image installs LibreOffice. Running the server any other
way, install LibreOffice yourself, or set `SOFFICE_PATH` to its `soffice`
program. On Windows without LibreOffice, Microsoft Word is used if it's
installed. Without either, "Download PDF" says so, and the Word file still
works for staff. The signing page only offers the PDF. Emails still attach the Word file.

**E-signatures.** Whoever sends a works order first signs it on screen (draw,
or type a name). The email ends with a private link,
`<APP_URL>/sign/works-order/<token>`, where the subcontractor reviews it, signs
and ticks to agree. That accepts it, and a signed copy is emailed to them and
to whoever issued it. Both signatures are printed in section 9 of the Word file
(the `{{sig:issued}}` and `{{sig:accepted}}` markers). With each signature the
server keeps the signer's name, the time, IP address and browser, and, for
acceptance, a SHA-256 hash of the document they were sent. Only a hash of the
link is stored. A link works for 30 days. Sending the order again makes a new
link and the old one stops working. Revising or cancelling the order also
closes the link. Section 9 on the works order page also has signing buttons. **Sign** signs a draft ahead of time: it goes out when the same person sends the order, and any change to the details clears it. **Sign in person** lets the subcontractor sign on a staff device, which accepts the order and records who was with them. "Record signed copy" is still there for paper signatures. Set
`APP_URL` to the web app's address. Without it the link uses the first
`CORS_ALLOWED_ORIGINS` entry.

**Signing links to share.** "Create signing link" makes the same private link
without emailing it, to pass on by WhatsApp or text (`POST /works-orders/:id/link`).
On a draft it issues the order, with the same checks and signature as sending,
so it works without Gmail connected. "Email in Gmail" opens a message with the
link in the user's own Gmail, to check and send. It needs update rights on works orders, works for
7 days, is shown only until you leave the page, and replaces any earlier link. "Turn off link" closes it
(`DELETE /works-orders/:id/link`). Tokens are kept out of the API and nginx
request logs. Set `APP_URL` to a public https address, or the links only open
on your own computer.

While an order is waiting to be signed, its page checks every 10 seconds (the
lists every 20) and updates by itself once it's signed.

Emails go from one Gmail account through the Gmail API. The app may only send
from it, never read it. To connect the account:

1. In the [Google Cloud console](https://console.cloud.google.com) create a
   project and enable the **Gmail API**.
2. Set up the OAuth consent screen. For a Google Workspace account choose
   **Internal**. Otherwise choose External, then **publish** the app: while it
   is in "Testing", Google disconnects it after 7 days.
3. Create an OAuth client ID of type **Desktop app**, and put its ID and secret
   in `server/.env` as `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`.
4. In `server/` run `npm run gmail:connect`, open the address it prints and
   sign in with the sending account. Add the `GMAIL_REFRESH_TOKEN` line it
   prints to `server/.env`, and restart the server.
5. For Docker, put the same three settings in `docker.env`.

The refresh token can send email as that account, so treat it as a password. To
disconnect, remove the app at https://myaccount.google.com/permissions.

## Prototype limits

Worth knowing before this goes any further:

- **File uploads are recorded, not stored.** The certificate and grant screens
  capture the filename only. Real storage needs S3 or similar.
- **No PDF generation yet.** The quotation Documents tab is a placeholder.
- **Roles are stored but not enforced.** Every signed-in user can currently do
  everything; the `role` field is ready for permission rules to be added.
- **Passwords are hashed, but there is no reset flow.**
