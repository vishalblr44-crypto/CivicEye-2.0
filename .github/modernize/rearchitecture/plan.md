# CivicEye 2.0 Incremental Implementation Plan

## Safety baseline

- Keep the existing React, Express, Mongoose, and MongoDB application as the starting point.
- Preserve all existing collections and documents. Do not drop collections, reset the database, or rewrite existing complaint/user records destructively.
- Existing local database inventory: `users` has 4 documents (all `citizen`); `complaints` has 1 document. Only aggregate counts were read.
- Extend schemas with backward-compatible optional/defaulted fields first. Backfill existing documents only through an explicit, idempotent migration with a dry-run and backup.
- Allow public Citizen and Complaint Officer registration only through their role-specific endpoints; never accept a role from generic public signup or allow public Super Admin registration.
- Keep the existing CivicEye background asset and shared background component; no replacement images.

## Current implementation findings

- The following findings describe the initial audit before implementation began.
- Frontend: one Vite React SPA. `frontend/src/App.jsx` contains intro, auth, citizen dashboard, report modal, complaints list, and profile state in one file. React Router is mounted but no routes are defined.
- Backend: one Express app with health, auth/profile, and authenticated citizen complaint endpoints. Route logic is directly implemented in route files; there is no controller/service/repository layer yet.
- Existing MongoDB models: `User` and `Complaint`. User roles already enumerate `citizen`, `officer`, and `admin`; no officer/admin management existed at audit time.
- Complaints currently store owner, title, category, location text, description, status and timestamps. No tracking ID, coordinates, evidence, assignments, AI result, or history exists.
- Existing frontend dependency versions: React/React DOM 19.3.1, React Router 7.18.7, Vite 8.4.0, lucide-react 1.82.0, React plugin 6.3.0.
- Existing backend dependency versions: Express 5.3.0, Mongoose 9.13.1, JWT 9.0.3, bcryptjs 3.0.3, cors 2.8.6, dotenv 18.0.10, nodemon 3.1.14. Runtime observed: Node 24.21.0.
- Current background asset is the Unsplash image URL in `frontend/src/App.jsx`; the shared `GlobalBackground` renders the image, shade, grain, and continuous drift.
- No FastAPI service, Socket.IO, map, Cloudinary integration, test suite, deployment manifests, or CI workflows were found.

## Phases and completion gates

### 0. Baseline and compatibility (complete)
- Inventory source, dependencies, background, auth, schemas, API surface, and aggregate record counts.
- Gate: existing frontend build passes; existing MongoDB data remains untouched.

### 1. Platform foundation
- Separate frontend app shell, auth, citizen workspace, officer workspace, and admin workspace into focused route/layout modules while retaining the shared background at the app shell.
- Add server-side role authorization and explicit, audited privileged-account provisioning. Citizen and Complaint Officer registration are role-specific and immediately usable; Super Admin remains limited to secure setup/bootstrap.
- Add backend validation/configuration hardening and automated API tests.
- Gate: citizens cannot invoke officer/admin APIs; users cannot change their own role; current auth and profile flows still work.

#### Progress: RBAC foundation
- JWT authentication now reloads the account's current role from MongoDB, so role changes and deleted accounts take effect without trusting a role claim in an old token.
- Existing complaint endpoints are restricted to authenticated citizens. Public registration continues to create only citizen accounts, and profile updates do not accept role changes.
- Added `npm run bootstrap:admin`, a one-time CLI that refuses to run if an admin exists or the supplied email already belongs to an account. It creates a new admin only; it does not promote or modify existing users.
- Added `.env.example` entries for bootstrap credentials. Supply them through the local environment, use a password of at least 16 characters, and remove them after successful bootstrap.
- Verification: backend authorization tests pass; backend syntax checks pass; live local login and citizen complaint listing pass, and unauthenticated complaint access returns 401. No database records were changed by this implementation.

### 2. Complaint lifecycle and audit history
- Extend the existing complaint model additively with tracking ID, structured address/coordinates, evidence references, priority, department, assigned officer, AI result, and resolution details.
- Add separate append-only complaint history records for submission, every status transition, assignment, remarks, rejection, resolution, and eligible reopen reasons.
- Add owner/role-scoped lifecycle endpoints and controlled status transitions.
- Gate: all existing complaint documents remain readable; each transition has an attributable history row; invalid transitions are rejected.

### 3. Citizen reporting, location, and evidence
- Add map-based location selection and address/coordinate validation.
- Add signed, size/type-limited Cloudinary uploads; persist only verified asset metadata/references.
- Add nearby issue discovery, support/vote, feedback, and complaint history.
- Gate: upload credentials stay server-side; evidence ownership and complaint access are enforced.

### 4. Officer and admin operations
- Add department/officer records and secure assignment, acceptance, work updates, before/after evidence, resolution, queue, and performance APIs.
- Add admin management for users, departments, complaints, assignments, priorities, and settings.
- Gate: every privileged API has server-side role checks and an audit trail; citizens cannot access other users' private data.

### 5. AI service
- Add a separate FastAPI service with versioned, authenticated Node-to-AI requests and explicit timeout/error behavior.
- Implement complaint classification and confidence first; then image-based severity, duplicate detection, clustering, recurrence, volume forecasting, and risk alerts as independently testable modules.
- AI output remains advisory; it does not automatically reject or resolve complaints.
- Gate: model, dataset/source, licensing, resource budget, confidence policy, and sensitive-data handling are agreed before selecting/loading a model.

### 6. Realtime notifications and analytics
- Add Socket.IO room authorization and durable in-app notifications backed by MongoDB; emit only after successful state changes.
- Add role-scoped analytics, performance views, and safe CSV/PDF exports.
- Gate: reconnects recover from durable notification state; event delivery cannot bypass API authorization.

### 7. Deployment and release
- Configure Vercel, Render (Node and FastAPI), MongoDB Atlas, Cloudinary, production CORS, secrets, health checks, logging, backups, and CI.
- Use environment-specific configuration; never commit `.env` files or credentials.
- Gate: production-like integration checks pass; backup/restore and migration rollback procedures are documented.

## Decisions needed before provider-specific work

- NLP hosting/model strategy selected: a local open-source transformer served through FastAPI; labeled training-data availability still needs confirmation before classification/model choices.
- Map provider selected: Leaflet with OpenStreetMap tiles.
- Officer/admin provisioning policy selected: one-time CLI bootstrap, not public registration.
- Cloudinary account/configuration must be supplied through local/deployment environment variables, never pasted into chat or committed.
