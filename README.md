# Shop — E-Commerce App

A full-stack e-commerce application with a Node.js/Express backend and a vanilla HTML/CSS/JS frontend.

## Tech Stack

**Backend**
- Node.js + Express
- SQLite (better-sqlite3) — file-based, no separate DB server needed
- JWT authentication (jsonwebtoken)
- Stripe (payments)
- Cloudinary (image uploads)
- Resend (transactional email)

**Frontend**
- Vanilla HTML, CSS, JavaScript (no framework, no build step)

## Project Structure

```
.
├── backend/          # Express API + SQLite database
│   └── src/
└── frontend/          # Static HTML/CSS/JS
    ├── assets/
    ├── css/
    ├── js/
    └── pages/
```

## Prerequisites

- Node.js (v18+ recommended)
- A code editor with a static server, e.g. **VS Code + "Live Server" extension** (used to serve the frontend at `http://127.0.0.1:5500`)

## Setup

### 1. Clone the repo
```bash
git clone <your-repo-url>
cd <repo-name>
```

### 2. Backend setup
```bash
cd backend
npm install
```

Copy the environment template and fill in your own values:
```bash
cp .env.example .env
```

You'll need your own API keys for:
- **Stripe** — https://dashboard.stripe.com/apikeys (test mode keys are fine)
- **Cloudinary** — https://cloudinary.com/console

Initialize and seed the database:
```bash
npm run db:init
npm run db:seed
```

Start the backend:
```bash
npm start
```
The API will run at `http://localhost:5000`. Quick check it's working:
```
http://localhost:5000/api/health
```
You should see a JSON response like `{"status":"ok", ...}`.

### 3. Frontend setup
Open the `frontend/` folder in VS Code and launch it with the **Live Server** extension (or any static server), so it runs at `http://127.0.0.1:5500` — this matches the `FRONTEND_URL` expected by the backend (for CORS).

Then open `frontend/pages/index.html` in your browser via Live Server.

## Environment Variables

See `backend/.env.example` for the full list. Key ones:

| Variable | Description |
|---|---|
| `PORT` | Port the backend runs on (default `5000`) |
| `FRONTEND_URL` | URL of the running frontend, used for CORS |
| `DATABASE_PATH` | Path to the SQLite database file |
| `STRIPE_SECRET_KEY` | Stripe secret API key |
| `CLOUDINARY_*` | Cloudinary credentials for image uploads |
| `JWT_SECRET` | Secret used to sign auth tokens — use a long random string |

## License

MIT 