# MGPS Scholarship Exam Portal

Standalone React + Vite student portal for scholarship exam signup, login, exam attempts, released results, profile editing, and light/dark appearance settings. The responsive exam workspace includes question navigation, answer clearing, persistent review flags, section switching, instructions, and a submission review. Signup uses a fixed India `+91` prefix and accepts 10-digit mobile numbers. Admin exam management stays in the ERP; admins can remove active student accounts from the enrolled list while submitted exam history is retained. This deployment serves students only. The app uses Tailwind CSS 4 utility classes and Ant Design components, and authenticates against the existing MGPS ERP API.

## Run locally

1. Start the ERP backend on port `5000` (`npm --prefix backend run dev` from the repository root).
2. In a separate terminal, install and start this app:

   ```powershell
   Set-Location exam-portal
   npm install
   npm run dev
   ```

3. Open `http://localhost:5174` for student signup/login. `/student` is also supported.

The Vite development server proxies `/api` requests to `http://localhost:5000`. Copy `.env.example` to `.env.local` to override the backend target or API base URL.

For Vercel, set the project root directory to `exam-portal`, use the included `vercel.json` build/output settings, and set `VITE_API_BASE_URL` to the ERP API origin with the `/api` suffix. The portal uses a short-lived signed student token in `sessionStorage` and sends it as a Bearer token; it does not store the student's password.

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
