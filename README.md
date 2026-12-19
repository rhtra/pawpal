# PawPal — Pet Care & Reservation Platform

React 18 + TypeScript + Tailwind CSS frontend, Node.js/Express TypeScript API, and PostgreSQL database.

## Features
- Pet parent registration/login with bcrypt password hashing and JWT authentication.
- Pet registration with image upload (JPEG, PNG, WebP; max 5 MB).
- Pet grooming and vet reservations.
- Pet hotel reservations billed in **24-hour blocks** (partial blocks round up). Demo rate: **₱1,200 per 24 hours**.
- Camera access button using the current device camera via browser `getUserMedia`.
- Pet food and supplies catalog, cart, checkout, and stock decrement in a PostgreSQL transaction.
- Responsive dashboard and navigation.

## Requirements
- Node.js 20.19+ or 22.12+ recommended (Vite 6 is pinned to avoid Vite 8/Rolldown native binding surprises).
- PostgreSQL 14+.

## 1. Configure PostgreSQL
Create a database, for example:

```bash
createdb pawpal
```

Apply the schema:

```bash
psql -d pawpal -f server/sql/schema.sql
```

## 2. Configure and run the API

```bash
cd server
cp .env.example .env
```

Edit `server/.env` with your PostgreSQL credentials and a long random `JWT_SECRET`. Then:

```bash
npm install
npm run dev
```

API runs at `http://localhost:4000`; health check: `http://localhost:4000/api/health`.

## 3. Run the frontend
In a second terminal, from the project root:

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`.

## API overview
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET/POST /api/pets`, `DELETE /api/pets/:id`
- `GET/POST /api/reservations`, `POST /api/reservations/hotel`
- `GET /api/products`, `POST /api/orders`

Authenticated routes require `Authorization: Bearer <token>`.

## Camera feed note
The camera preview uses the browser's local camera. A real hotel CCTV integration needs a camera/NVR that publishes a secure WebRTC or HLS stream through a backend/media gateway. Browsers do not play raw RTSP URLs directly. Configure authorization per customer/booking and never put camera passwords or permanent stream secrets in frontend code.

## Production checklist
- Set a strong `JWT_SECRET`, configure HTTPS, strict CORS, rate limits and database backups.
- Use object storage (S3-compatible) for pet images instead of local `server/uploads` on ephemeral hosts.
- Add email verification, password reset, refresh-token/session revocation, audit logs, and stricter validation.
- Add hotel capacity/kennel inventory and transactional overlap checks before accepting stays. Current MVP calculates the 24-hour price but does not yet enforce room capacity or prevent overlapping hotel reservations.
- Add payment gateway and order fulfillment/shipping workflow before taking real payments.
- Integrate an authenticated WebRTC/HLS CCTV service for remote live viewing; browser camera permission is only a local preview.

This is a functional development MVP, not a production-hardened booking/payment platform.
