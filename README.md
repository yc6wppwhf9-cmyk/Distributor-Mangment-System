# Priority Bags – Distributor Management System

Ordering portal for Priority Bags distributors, with admin, sales, warehouse and management dashboards.

## How it runs

| Part | Code | Hosted on | Deploys from |
|---|---|---|---|
| Backend API (FastAPI + MongoDB) | `backend/` | Render | `main` branch |
| Website (React) | `frontend/` | Vercel | the branch set in Vercel |

- **Backend entry point:** `backend/main.py` (`app`). Render starts it through `run.py`. `backend/server.py` is an old copy and is not used.
- **Frontend:** `cd frontend && yarn install && yarn build` (uses craco). Set `REACT_APP_BACKEND_URL` to the backend URL.

## Backend settings (environment variables)

`MONGO_URL`, `DB_NAME`, `SECRET_KEY`, `FERNET_KEY`, `RESEND_API_KEY`, `SENDER_EMAIL`, `ADMIN_EMAIL`,
`WAREHOUSE_EMAIL`, `MANAGEMENT_EMAIL`, `FEEDBACK_EMAIL`, Interakt and Cloudinary keys, and for the
automatic stock email: `EMAIL_USER_STOCK`, `EMAIL_PASS_STOCK`, `EMAIL_IMAP_SERVER`, `EMAIL_SUBJECT_KEYWORD`.
Keep their values in Render, never in this repository.

## Rules the backend enforces

- Order prices and totals come from the current product price, never from the browser.
- An order's colours are split evenly but never beyond each colour's stock; if any step of checkout
  fails, all stock taken is returned.
- Order numbers come from an atomic counter (`counters` collection) and are unique.
- A distributor can cancel only their own order; a salesperson only their assigned distributors' orders.
  Stock is returned exactly once per cancelled order.
- Only the super admin can create admin, sales, warehouse or management accounts. Nobody can create a
  super admin through the portal.
- Passwords are stored only as one-way hashes. An admin cannot see a password, only set a new one.
- The stock import sets products missing from the sheet to 0 only when that looks like a full stock
  file; a partial sheet needs confirmation.

## Tests

`backend/tests/test_order_safety.py` checks the rules above against a throwaway local MongoDB
(see the instructions at the top of that file). Run it before every release.
