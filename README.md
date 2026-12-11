# CivicEye

CivicEye is a React/Vite civic reporting app backed by Express, MongoDB, JWT authentication, Socket.IO notifications, and private complaint evidence storage.

## Requirements

- Node.js 18 or newer
- MongoDB (local or Atlas)

## Run locally

1. Configure the backend:

   ```powershell
   cd backend
   Copy-Item .env.example .env
   ```

   Set `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters, and `CLIENT_ORIGIN` in `backend/.env`. Optionally set `PORT` and `EVIDENCE_STORAGE_DIR` (a private, persistent directory outside the web root). The frontend reads `VITE_API_URL` at build time and defaults to `http://localhost:4000/api`.

2. Install and start the API:

   ```powershell
   npm install
   npm run dev
   ```

3. In a second terminal, start the frontend:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

   Open the Vite URL (normally `http://localhost:5173`). If the API is hosted elsewhere, set `VITE_API_URL` to its `/api` URL in the frontend environment.

## Account registration and first super-admin

Citizen registration is available at `/register/citizen`; successful registration signs in and opens the Citizen dashboard. Officers can register at `/register/officer` with their Officer ID, active department, email, and password. Registration creates an active Complaint Officer account and opens the Officer dashboard immediately. Super Admins do not approve citizen or officer registrations.

To safely enable legacy officer accounts that were disabled only by the former registration status, first preview and then explicitly apply the migration:

```powershell
cd backend
npm run migrate:registration-status
npm run migrate:registration-status -- --apply
```

The default run is read-only. The apply run saves a metadata-only backup of legacy registration flags before reactivating legacy pending/rejected officer accounts and creating any missing officer profile records. It preserves all existing users, departments, complaints, evidence, and ObjectIds.

On backend startup, CivicEye safely creates any missing default departments (Roads and Infrastructure, Water Supply, Sanitation and Waste Management, Electricity, Public Health, Street Lighting, Parks and Public Spaces, and Traffic and Transportation). Existing department records are preserved, including inactive departments. The officer registration dropdown loads active departments from `GET /api/auth/departments`.

To create the initial Super Admin in the browser, set `ADMIN_SETUP_SECRET` in `backend/.env` to a unique random value of at least 32 characters, then open `/setup/admin`. For example, generate a secret in PowerShell with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

The setup page accepts the secret once and creates the first Super Admin account. Setup is disabled once a Super Admin (or legacy admin) exists. Remove `ADMIN_SETUP_SECRET` from the backend environment after setup and use HTTPS outside local development. Each role has a separate login URL: `/login/citizen`, `/login/officer`, and `/login/admin`.

The existing command-line bootstrap remains available as an alternative. Set `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and a unique `BOOTSTRAP_ADMIN_PASSWORD` of at least 16 characters in `backend/.env`, then run:

```powershell
cd backend
npm run bootstrap:admin
```

The script can promote one legacy `admin` account only when its email matches the configured bootstrap email and no other legacy admin accounts exist. It refuses ambiguous or duplicate super-admin setup. Remove bootstrap credentials from the environment after use.

Super Admins can also provision officer accounts directly from the Officers view. The generated temporary password is displayed once; share it through a secure channel. Officers are assigned to an active department.

### Authentication and account data safety

The configured `MONGODB_URI` is the source of truth for user accounts. CivicEye does not fall back to local or in-memory account storage. Citizen and officer registration assign their roles on the server, hash passwords with bcrypt, and wait for MongoDB to save the `User` document before returning success. The unique email index and duplicate-key handling prevent duplicate registrations.

Login normalizes email addresses, compares the submitted password with the stored bcrypt hash, and requires the selected canonical role (`CITIZEN`, `COMPLAINT_OFFICER`, or `SUPER_ADMIN`) to match the account. Legacy `citizen` and `officer` role values remain supported. A legacy `admin` value is not implicitly granted Super Admin access; use the designated secure bootstrap process to promote one explicitly selected legacy administrator.

Authentication must never reset or rewrite an existing password hash automatically. Do not delete user or complaint records to troubleshoot login. If existing accounts are missing, first verify that `MONGODB_URI` selects the intended Atlas cluster and database, then restore the complete user documents from a trusted Atlas backup if needed. Metadata-only registration backups cannot restore credentials. Validate registration, login, and persistence across restarts against a dedicated non-production database; do not create test accounts in production.

## Roles and workflow

- **CITIZEN**: register, submit and track private complaints, attach evidence, respond to information requests, message staff, and provide resolution feedback.
- **COMPLAINT_OFFICER**: review new submissions routed to their department, request evidence, accept/reject, assign departments, update progress, add internal notes, upload resolution evidence, and message citizens.
- **SUPER_ADMIN**: inspect platform summaries, citizens, officers, complaints and evidence; manage departments and accounts; review audit history and technical errors; and open read-only citizen/officer previews.

All protected API access is authorized using the server-side account role. Complaint evidence is stored outside static serving and is streamed only through authenticated, complaint-scoped routes. The default local storage folder is `backend/private-evidence/`; it is excluded from version control. Use persistent private storage and backups in production.

Notifications are persisted in MongoDB and sent in real time to authenticated Socket.IO sessions. Browser desktop alerts are optional; in-app notifications remain available. Super Admins can inspect API/database health and recent failed API requests, authentication failures and notification errors in the Technical dashboard.

Complaint workflow states are stored as `SUBMITTED`, `PENDING_REVIEW`, `ACCEPTED`, `REJECTED`, `MORE_INFORMATION_REQUIRED`, `ASSIGNED`, `IN_PROGRESS`, `RESOLVED`, and `CLOSED`. Existing legacy status values remain readable; updated complaints are written using the canonical values. Authentication and evidence-upload endpoints are rate limited.

## Validation

```powershell
cd backend
npm test
```

```powershell
cd frontend
npm run build
```
