# MGPS Exam Office

Standalone React + Vite portal for organising school examinations, scholarship tests, and city competitions. The app is JavaScript/JSX (no TypeScript), uses Tailwind CSS 4 utility classes for layout/styling and Ant Design components, and authenticates against the existing MGPS ERP API.

## Run locally

1. Start the ERP backend on port `5000` (`npm --prefix backend run dev` from the repository root).
2. In a separate terminal, install and start this app:

   ```powershell
   Set-Location exam-portal
   npm install
   npm run dev
   ```

3. Open `http://localhost:5174` and sign in with an existing ERP administrator (`ADM-...`) or clerk (`CLK-...`) account.

The Vite development server proxies `/api` requests to `http://localhost:5000`. Copy `.env.example` to `.env.local` to override the backend target or API base URL.

For a deployed portal, set `VITE_API_BASE_URL` to the ERP API origin with the `/api` suffix (for example `https://api.example.com/api`) and add the portal's exact origin to the backend `CORS_ORIGINS` configuration. Credentialed requests use the ERP's existing HTTP-only session cookie; no password or session token is stored by this frontend.

## Build

```powershell
npm run build
npm run preview
```

## API

All routes below are mounted under `/api/exam-portal`, require an authenticated ERP session or Bearer token, and return JSON. Program and registration writes are restricted to `admin` and `clerk`; program reads are available to `admin`, `clerk`, `teacher`, and `student`. Registration records are limited to `admin` and `clerk`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/programs?search=&category=&status=` | List programmes; filters are optional |
| `GET` | `/programs/:programId` | Read one programme |
| `POST` | `/programs` | Create a school exam, scholarship, or city competition |
| `PUT` | `/programs/:programId` | Update programme details |
| `DELETE` | `/programs/:programId` | Delete a programme only when it has no registrations |
| `GET` | `/programs/:programId/registrations` | List a programme's registrations |
| `POST` | `/programs/:programId/registrations` | Register a student while registration is open |
| `PATCH` | `/programs/:programId/registrations/:registrationId` | Update registration status, score, or result |
| `DELETE` | `/programs/:programId/registrations/:registrationId` | Remove a registration |

Programme categories are `school_exam`, `scholarship`, and `city_competition`. Programme status values are `draft`, `upcoming`, `registration_open`, `in_progress`, and `completed`. Registration status values are `registered`, `confirmed`, `attended`, and `withdrawn`. A capacity of `0` means unlimited.

## Persistence

Programme and registration records use the ERP's existing Mongoose model layer and are included in the PostgreSQL schema initializer. MongoDB deployments create the collections/indexes through the normal model lifecycle. When adding these models to an existing PostgreSQL deployment, apply the repository's normal PostgreSQL schema-initialization/migration procedure before starting the updated backend.
