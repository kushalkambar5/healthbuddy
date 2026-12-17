# HealthBuddy

Belagavi NP-NCD screening, lab confirmation, and 30-day follow-up portal built with Next.js, Drizzle ORM, PostgreSQL, and NextAuth.

## Roles

- **ASHA (`/asha`)**: Registers adults aged 30+, records CBAC risk scores and Part B red flags, and tracks overdue home-visit tasks.
- **ANM / MPW / CHO (`/aam`)**: Runs Queue 1 initial BP and random blood sugar screening, enters Stage-2 morning FBS/PPBS results, and records 30-day checkups and medicine refills.
- **Lab Tech (`/lab`)**: Enters confirmatory glucose, BP, and annual organ surveillance results (creatinine, eGFR, urine albumin, lipids, ECG, eye, and foot checks).
- **Medical Officer (`/mo`)**: Reviews Queue 2 referrals by urgency tier, handles follow-up escalations and 90+ day defaulters, and issues treatment cards using IHCI/NP-NCD protocols.
- **Patient (`/patient`)**: Signs in with phone number and date of birth (with household member selection on shared phones) to view active medicines, past readings, and care contacts.

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env` from `.env.example` and set `DATABASE_URL` and `NEXTAUTH_SECRET`. Set `ENABLE_DEMO_LOGIN=true` if you want one-click demo logins on `/login`.

3. Create the database, push the Drizzle schema, and seed sample Belagavi data:

```bash
npx tsx db/create-db.ts
npm run db:push
npm run db:seed
```

4. Start the dev server:

```bash
npm run dev
```

## Scripts

- `npm run dev` - start Next.js development server
- `npm run build` - build production bundle
- `npm run lint` - run ESLint
- `npm run db:push` - push schema changes to PostgreSQL
- `npm run db:seed` - reset and seed sample PHC, AAM, village, staff, and patient records
- `npm run db:studio` - open Drizzle Studio
