# Staff HR and Payroll Management System

A full-stack HR management system for UK school staff, demonstrating secure authentication, role-based access control, payroll calculation using real UK tax and NI rates, and DevSecOps best practices.

## What This Demonstrates

This project shows how sensitive employee data — salaries, National Insurance numbers, DBS check records, payslips — should be protected in a real application. It demonstrates:

- **Role-based access control (RBAC)**: HR admins see everything; staff see only their own record; NI numbers are masked even for HR
- **UK payroll calculation**: PAYE income tax bands, National Insurance (Class 1), and Teachers Pension Scheme contributions calculated server-side
- **JWT authentication**: Short-lived access tokens (15 min) with 7-day refresh tokens stored in a revocation table
- **Audit logging**: Every sensitive data access is logged with user ID, timestamp, and IP
- **DBS expiry tracking**: Alerts HR to Disclosure and Barring Service certificates expiring within 90 days (a legal requirement for school staff)

## How It Works

```
backend/           Express API (Node.js)
  db/              SQLite schema + init
  middleware/      JWT authentication, RBAC, security headers, CSRF
  routes/          auth, staff, leave, payroll
frontend/          Single-file SPA (no build step)
tests/             node:test suite — gates the GitHub push
```

The backend uses `node:sqlite` (Node 24 built-in), `bcryptjs` for password hashing at cost 12, and `jsonwebtoken` for HS256-signed tokens. The payroll calculator applies 2024/25 HMRC rates server-side — the client never receives or sends salary figures it could tamper with.

## Quick Start

```bash
cd backend && npm install && node index.js
# Server runs at http://127.0.0.1:3000
```

Demo credentials (all use `Password123!`):
- `hr_admin` — HR role: sees all staff, runs payroll, approves leave
- `headteacher` — same access as HR
- `james_teacher` — Staff role: sees only own record, submits own leave

## Running Tests

```bash
cd tests && npm install && npm test
```

All 38 tests must pass. They cover: health, auth flow, RBAC, security headers, input validation, payroll accuracy, leave balance deduction, and NI masking.

## Example Payslip Output

```json
{
  "name": "James Teacher",
  "pay_period": "2026-12",
  "pay_spine_point": 4,
  "annual_salary": 30087,
  "gross_pay": 2507.25,
  "income_tax": 295.95,
  "ni_deduction": 143.46,
  "pension_contribution": 215.62,
  "net_pay": 1852.22
}
```

## Key Takeaways

1. **Salary data must be calculated and held server-side.** Never trust the client to submit pay figures.
2. **NI numbers and other PII should be masked at the API layer**, not just in the UI — a compromised frontend should not expose full NI numbers.
3. **DBS compliance is a legal obligation** under the Rehabilitation of Offenders Act and Keeping Children Safe in Education (KCSiE). Systems that handle DBS expiry reduce safeguarding risk.
4. **RBAC must be enforced in middleware**, not per-route if-statements — consistent enforcement prevents privilege escalation through overlooked endpoints.
5. **Audit logs are non-negotiable for HR systems** — the Data Protection Act 2018 and UK GDPR require accountability for who accessed sensitive personal data and when.

## Further Reading

- [UK Teachers Pay Scales (Gov.uk)](https://www.gov.uk/government/publications/school-teachers-pay-and-conditions)
- [OWASP Broken Access Control](https://owasp.org/Top10/A01_2021-Broken_Access_Control/)
- [ICO Guide to UK GDPR — Accountability](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/)
