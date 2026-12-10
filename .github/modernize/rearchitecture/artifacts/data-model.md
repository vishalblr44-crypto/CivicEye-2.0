# Existing Data Model

## Entities

### User — `backend/models/User.js`
- Collection: Mongoose default `users`.
- Fields: `_id` (ObjectId), `name` (required, trimmed, 2–80 chars), `email` (required, unique, lowercase, trimmed), `phone` (string, optional/default empty, max 20), `address` (string, optional/default empty, max 240), `password` (required, hidden from normal queries), `role` (enum `citizen|officer|admin`, default `citizen`), `createdAt`, `updatedAt`.
- Relationships: no explicit Mongoose relations. Public auth response omits password.
- Validation: schema constraints plus route-level name/email/password validation.

### Complaint — `backend/models/Complaint.js`
- Collection: Mongoose default `complaints`.
- Fields: `_id` (ObjectId), `user` (required indexed ObjectId ref `User`), `title` (required, trimmed, 3–120 chars), `category` (required enum `Road Damage|Garbage|Water Leakage|Streetlight|Drainage|Public Property`), `location` (required trimmed string, 3–240 chars), `description` (optional trimmed string, max 1000, default empty), `status` (enum `Submitted|Under Review|In Progress|Resolved`, default `Submitted`), `createdAt`, `updatedAt`.
- Relationship: each complaint references one user; no history, officer, department, evidence, geo-coordinate, or notification relation exists.
- Transactions: no explicit transaction boundary found.

## Existing data observation

Read-only aggregate counts against the configured local MongoDB: `users` = 4 (all citizens); `complaints` = 1. No document values were read or modified. Preserve these collections and documents.

## Key entities

Only `User` and `Complaint` schemas currently exist. Departments, complaint history, notifications, AI analyses, evidence metadata, support/feedback, and audit events are not modeled.
