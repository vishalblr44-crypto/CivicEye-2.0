# Existing Technology Stack

- **Languages:** JavaScript (ES modules), JSX, CSS, HTML.
- **Runtime:** Node.js 24.21.0 observed; package manifests do not declare an `engines` range.
- **Frontend:** React 19.3.1, React DOM 19.3.1, React Router DOM 7.18.7, Vite 8.4.0, `@vitejs/plugin-react` 6.3.0, lucide-react 1.82.0.
- **Backend:** Express 5.3.0, Mongoose 9.13.1, MongoDB Node driver via Mongoose, jsonwebtoken 9.0.3, bcryptjs 3.0.3, cors 2.8.6, dotenv 18.0.10, nodemon 3.1.14.
- **Persistence/auth:** MongoDB local URI is shown in `.env.example`; Mongoose models; bcrypt password hashing; JWT bearer tokens with an 8-hour expiry.
- **Build/run scripts:** frontend `dev`, `build`, `preview`; backend `dev`, `start`.
- **Configuration:** frontend API origin is hardcoded in `src/App.jsx`; backend reads `PORT`, `CLIENT_ORIGIN`, `MONGODB_URI`, and `JWT_SECRET`. The example secret is a placeholder and must not be used in a deployed environment.
- **External resource:** the background image is fetched from Unsplash. No AI/NLP, mapping, image-upload, Socket.IO, or deployment dependencies are present.
- **Tests/tooling:** no test, lint, type-check, or CI script is declared in either package manifest.
- **Deprecated/EOL APIs:** none identified from the inspected source/manifests; this is not a full dependency vulnerability scan.
