# SEG OneDesk — v0.1 pilot release

Working, single-server software for internal financial and management workflows. Web + installable Progressive Web App (PWA) for Android and iOS. Source code included. The initial database is empty; no real financial records, credentials or employee data are supplied. This is not an externally deployed service or a certified production finance system.

## 1. Run locally (Windows / Mac / Linux)

Requires Python 3.11 or 3.12 and internet access to install dependencies. Extract ZIP first. Open a terminal in this directory. On Windows, use the included BAT file (requires Python launcher `py`); on Mac/Linux run `bash Start-local-Mac-Linux.sh`. Enter a unique initial admin password of 12+ characters. Open http://127.0.0.1:8000 and sign in as `admin`. Keep the terminal running. For the first run on Mac, use Terminal instead of bypassing Gatekeeper for unknown apps. Local HTTP mode is restricted to loopback and must not be exposed to the network.

Manual equivalent (Mac/Linux):

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
read -s ADMIN_PASSWORD; export ADMIN_PASSWORD
export COOKIE_SECURE=0
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

## 2. Deploy a live pilot on an internet-facing server

Suggested initial infrastructure: Google Compute Engine Linux VM in an India region, with a static IP, 2 vCPU / 4 GB RAM as a starting point, persistent disk sized for documents, and Docker Engine + Compose plugin. Adjust after load testing. The package uses SQLite and local persistent files, not the earlier proposed PostgreSQL / Cloud Storage architecture. Use only one application instance; do not mount SQLite on shared network file storage. Production-grade scale requires a database and object-storage migration.

1. Create the VM, reserve a static public IP and configure a firewall: allow 80/443, restrict SSH to authorised administrators. Do not expose port 8000. Set a DNS A record for a domain that you control to the static IP. A suggested name is `onedesk.<your-domain>`; no domain has been registered or verified.
2. Install Docker and Docker Compose plugin using official instructions appropriate to the operating system. Upload the extracted project to the VM. Run the following commands in its directory:

```sh
cp .env.example .env
chmod 600 .env
nano .env
# Set actual DOMAIN and unique ADMIN_PASSWORD. Never commit .env.
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 app caddy
```

3. Caddy attempts to obtain and renew a public TLS certificate when DNS and inbound ports are correct. Open `https://YOUR-DOMAIN` and check sign-in and the health endpoint `/api/health`. This Compose stack has not been run in the supplied execution environment; verify it on the target VM. Review the Caddy image version and request-body support before production; pin approved image digests following your IT policy.
4. Sign in as admin, change the bootstrap password and create individual accounts. The environment password is used only when the users table is empty. Never share user credentials. Keep the `.env` file private. Set up disk snapshots, monitoring, malware scanning, independent security review and restore testing before admitting real records.

## 3. Android & iPhone installation (same live system)

After HTTPS works, open the live site in Chrome on Android and select **Install app / Add to Home screen** from the browser menu. On iPhone open the site in Safari, tap Share, then **Add to Home Screen** (enable Open as Web App if offered). Both use the same backend. The app manifest and icon are included; confidential information is not cached for offline use. Internet connection required. Device testing is still required. No signed APK/AAB or IPA, native store package, or Google Play/App Store listing is included. For a later native store release, develop and sign a native client with suitable authentication, upload, download, notification and device handling.

## 4. Set up the first institution

In Users & SLA create individual users with consistent institution and department codes (e.g. SIU / IT). Roles available: admin, chairman, ceo, finance, accounts, hod, purchase, store, gate, employee, auditor. Group-wide roles can use GROUP as their institution. Use separate accounts for submitters and reviewers. Set the HOD to the same department as the submitter's bill. Create a Finance account for payment execution and Accounts for verification. Add vendors through Vendor master. Role defaults and module overrides are managed in Users & SLA; record access also depends on organisation, department, relationship and current ownership. Admin does not automatically have Chairman approval authority. Chairman and CEO have group-wide access to employee Drive records including private-to-management documents. Auditors have scoped read-only access by default.

## 5. Core daily workflows

**Bill:** New bill > choose institution, department, vendor, category, invoice and independent reviewers > create draft > attach required documents > submit. Purchase requires invoice, signed approval, gate entry and store entry; civil/service require invoice, signed approval and work completion. Other requires invoice and signed approval. HOD, gate/store for purchase, Accounts, optional CEO, and Chairman approve in order. Reviewers can return, reject or hold with a reason. Only Chairman final approval makes the bill available in Payments. The pilot treats supporting documents as attachments, not independently certified electronic signatures. A returned bill can receive additional documents; basic draft editing is available as described in the interface. No hard deletion of approved records.

**Payment:** Payments lists approved payable, paid, reserved and uncommitted balance. Concerned submitter recommends a first release; Accounts/Finance/CEO prepare a full or partial amount; Chairman authorises. Chairman can authorise directly. Finance records the bank UTR after actual payment; the software does not move funds. Reserved amounts and settled amounts are checked atomically in integer paise to prevent overpayment. A scheduled release cannot be marked paid ahead of its date. Use Print authorisation sheet to print/save a PDF for the current authorised selection. CSV exports open in Excel. Separate payment rows preserve each tranche; payment sheets show per-release balances, not cumulative balance across repeated rows for a bill.

**Assignment / point:** Create work, meeting point, project point or document request with an accountable employee and deadline. Employee adds progress and evidence, submits completion, then assigning authority verifies and closes or reopens. Extensions and reassignment are audited; original deadline retained. My Bucket and MIS show age, current owner and overdue days.

**Drive:** Upload official documents into an employee folder with category and visibility. Search by title, filename, owner, department and institution. Bill/task/payment attachments are segregated from official Drive. Files are retrieved using authenticated download links; no public file links. Document search is metadata-only, not OCR/full-text or AI. No preview/version restore yet. Files up to 20 MB, PDF/images/Office/text. No malware scanner bundled: add one before real data.

**Ageing:** Current bucket age and total age are elapsed whole calendar days (24-hour intervals). Overdue counts started 24-hour periods after deadline. Dates and times display in IST. SLA applies when each new stage is entered; due dates are stored with offsets. Hold reasons are visible; timers continue running, so reports must distinguish hold delays from employee fault. No working-day/holiday calendar or automated push/email/WhatsApp escalation in this version. Refresh updates current age. The dashboard shows current and overdue items; external notifications require integration.

## 6. Backup and restore

Back up SQLite and file storage together. Stop app briefly for a consistent snapshot. Run in the project directory (on a trusted server):

```sh
mkdir -p backups
chmod 700 backups
docker compose stop app
docker compose run --rm --no-deps -T app python -c "import sys,tarfile; t=tarfile.open(fileobj=sys.stdout.buffer,mode='w|gz'); t.add('/data',arcname='records'); t.close()" > backups/onedesk-$(date +%F-%H%M).tar.gz
docker compose start app
```

Verify archive integrity, encrypt backups and move copies to restricted off-site storage. Test restoration on an isolated VM using a fresh data volume, never overwrite a working system without a tested rollback. Keep original file ownership compatible with UID 10001. Do not run `docker compose down -v` on an active system; it removes persistent volumes.

## 7. Tests / release boundaries

Backend integration test: `python -m pip install httpx==0.28.1` then `python -m unittest discover -s tests -v`. It creates a temporary database and tests mandatory documents, duplicate invoice prevention, all approval stages, role and cross-institution isolation, payment reservation, full/partial settlement, assignment progress and verification, private Drive access and request-header protection. Frontend JavaScript syntax and local browser smoke checks are included in the release verification notes if performed.

Before production: security assessment; MFA/SSO and account recovery; automated external notifications and reminders; malware scanning; stronger immutable/off-site audit retention; disaster recovery; capacity/load testing; scoped confidential permissions review; data retention/privacy policy; GST/TDS/accounting reconciliation; bank beneficiary verification; formal UAT and mobile device tests. Dedicated budget, purchase order/GRN and gate register modules, OCR, AI search, recurring tasks, calendar holidays, detailed performance analytics and ERP integration remain future scope. Users can currently attach PO/GRN/gate records, track work completion, and view/export core MIS; these are not full procurement/ERP modules. PDF via browser print, CSV rather than native .xlsx. No claim of regulatory compliance or app store certification is made.

# SEG-Desktop
