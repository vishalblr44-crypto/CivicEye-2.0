# Project Structure

- **Classification:** full-stack application with separate frontend and backend packages; not a monorepo workspace.
- **Frontend package:** `frontend/`
  - Entry: `index.html` loads `src/main.jsx`.
  - React entry: `src/main.jsx` mounts `App` inside `BrowserRouter`.
  - UI: `src/App.jsx` currently implements intro, login/register, citizen dashboard, report modal, complaints list, and profile.
  - Styling: `src/styles.css` contains landing/auth styles, dashboard styles, responsive rules, and the shared fixed cinematic background.
  - Current layer shape: single root component with local component functions/state; no route modules, service layer, or shared state layer.
- **Backend package:** `backend/`
  - Entry: `server.js` configures Express, CORS, JSON parsing, health, auth/profile, complaint routes, and error handling.
  - Routes: `routes/auth.js` contains registration, login, and profile handlers; `routes/complaints.js` contains authenticated complaint list/create handlers.
  - Persistence: `models/User.js` and `models/Complaint.js`; `config/db.js` connects Mongoose.
  - Middleware: `middleware/auth.js` verifies JWTs; there is no role authorization middleware.
  - Current layer shape: Express route handlers directly perform Mongoose operations; no controller/service/repository separation.
- **Functional areas present:** intro/authentication, citizen profile, citizen complaint submission/listing, health endpoint.
- **Functional areas not present:** officer/admin portals, department management, status history, maps, file storage, notifications, AI, analytics, realtime events, tests, and deployment configuration.
- **File inventory:** excluding dependencies/build output, 19 non-generated project files including package lockfiles and local environment files: 7 backend runtime source files, 4 backend package/environment files, 3 frontend source files, 3 frontend package/HTML files, and 2 root files.
- **Existing background:** `App.jsx` uses the image URL `https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1800&q=85`; `GlobalBackground` renders image, shade, grain and CSS drift globally.
