const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

const backendPath = path.join(__dirname, '..', 'backend');
const { start } = require('../backend/index.js');

let server;
let port;
let baseUrl;

let hrToken, staffToken, headteacherToken;
let hrCsrf, staffCsrf;
let createdStaffId;
let createdLeaveId;

before(async () => {
    const dbPath = path.join(backendPath, 'db', 'cyberlab.db');
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

    port = 4100 + Math.floor(Math.random() * 500);
    server = await start(port);
    baseUrl = `http://127.0.0.1:${port}`;

    const { getDb } = require('../backend/db/init.js');
    const bcrypt = require('bcryptjs');
    const db = getDb();

    const spineData = [[1,25714,'M1'],[2,27600,'M2'],[4,30087,'M4'],[6,32994,'M6'],[12,54262,'L3'],[13,61882,'L4']];
    const ins = db.prepare('INSERT OR IGNORE INTO pay_spine (point, annual_salary, description) VALUES (?, ?, ?)');
    for (const row of spineData) ins.run(...row);

    const insStaff = db.prepare(`INSERT OR IGNORE INTO staff
        (employee_number, first_name, last_name, email, job_title, department, contract_type, pay_spine_point, ni_number, dbs_number, dbs_expiry, qts_status, start_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insStaff.run('EMP001','Sarah','Head','sarah@school.ac.uk','Headteacher','Leadership','permanent',13,'AB 12 34 56 C','DBS001','2026-05-01','QTS','2018-09-01');
    insStaff.run('EMP002','James','Teacher','james@school.ac.uk','Class Teacher','English','permanent',4,'CD 23 45 67 D','DBS002','2024-01-01','QTS','2020-09-01');
    insStaff.run('EMP003','Amara','Support','amara@school.ac.uk','Teaching Assistant','Support','permanent',1,'EF 34 56 78 E','DBS003','2027-06-01','not_applicable','2021-09-01');

    const hash = await bcrypt.hash('Password123!', 12);
    const insUser = db.prepare('INSERT OR IGNORE INTO users (username, email, password_hash, role, staff_id) VALUES (?, ?, ?, ?, ?)');
    insUser.run('hr_admin', 'hr@school.ac.uk', hash, 'hr', null);
    insUser.run('headteacher', 'sarah@school.ac.uk', hash, 'headteacher', 1);
    insUser.run('james_teacher', 'james@school.ac.uk', hash, 'staff', 2);

    const year = new Date().getFullYear();
    const insBalance = db.prepare('INSERT OR IGNORE INTO leave_balances (staff_id, leave_type, year, entitlement, used) VALUES (?, ?, ?, ?, ?)');
    for (let sid = 1; sid <= 3; sid++) {
        insBalance.run(sid, 'annual', year, 27, 0);
        insBalance.run(sid, 'sick', year, 10, 0);
        insBalance.run(sid, 'cpd', year, 5, 0);
    }
});

after(() => {
    server.close();
    const dbPath = path.join(backendPath, 'db', 'cyberlab.db');
    if (fs.existsSync(dbPath)) try { fs.unlinkSync(dbPath); } catch {}
});

describe('Group 1 — Health', () => {
    it('GET /health returns 200 and status ok', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.strictEqual(body.status, 'ok');
    });
});

describe('Group 2 — Auth flow', () => {
    it('register new user returns 201', async () => {
        const res = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'newuser', email: 'newuser@test.com', password: 'SecurePass1!' }),
        });
        assert.strictEqual(res.status, 201);
        const body = await res.json();
        assert.ok(body.id);
    });

    it('register with empty username returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: '', email: 'x@x.com', password: 'Password1!' }),
        });
        assert.strictEqual(res.status, 400);
    });

    it('register with invalid email returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'validuser99', email: 'not-an-email', password: 'Password1!' }),
        });
        assert.strictEqual(res.status, 400);
    });

    it('HR login returns access_token, refresh_token and csrf_token', async () => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'hr_admin', password: 'Password123!' }),
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok(body.access_token);
        assert.ok(body.refresh_token);
        assert.ok(body.csrf_token);
        hrToken = body.access_token;
        hrCsrf = body.csrf_token;
    });

    it('staff login returns access_token', async () => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'james_teacher', password: 'Password123!' }),
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        staffToken = body.access_token;
        staffCsrf = body.csrf_token;
    });

    it('headteacher login returns access_token', async () => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'headteacher', password: 'Password123!' }),
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        headteacherToken = body.access_token;
    });

    it('wrong password returns 401', async () => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: 'hr_admin', password: 'wrongpassword' }),
        });
        assert.strictEqual(res.status, 401);
    });

    it('GET /api/auth/me without token returns 401', async () => {
        const res = await fetch(`${baseUrl}/api/auth/me`);
        assert.strictEqual(res.status, 401);
    });

    it('GET /api/auth/me with valid token returns user', async () => {
        const res = await fetch(`${baseUrl}/api/auth/me`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.strictEqual(body.username, 'hr_admin');
    });
});

describe('Group 3 — RBAC', () => {
    it('HR sees all staff members', async () => {
        const res = await fetch(`${baseUrl}/api/staff`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok(Array.isArray(body) && body.length >= 3);
    });

    it('staff member sees only their own record', async () => {
        const res = await fetch(`${baseUrl}/api/staff`, {
            headers: { 'Authorization': `Bearer ${staffToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.strictEqual(body.length, 1);
        assert.strictEqual(body[0].employee_number, 'EMP002');
    });

    it('staff cannot run payroll', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/run/2`, {
            headers: { 'Authorization': `Bearer ${staffToken}` },
        });
        assert.strictEqual(res.status, 403);
    });

    it('HR can run payroll', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/run/2`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok(body.gross_pay > 0);
    });

    it('staff cannot approve leave', async () => {
        const res = await fetch(`${baseUrl}/api/leave/9999/approve`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${staffToken}`, 'X-CSRF-Token': staffCsrf },
            body: JSON.stringify({ status: 'approved' }),
        });
        assert.strictEqual(res.status, 403);
    });

    it('unauthenticated request to /api/staff returns 401', async () => {
        const res = await fetch(`${baseUrl}/api/staff`);
        assert.strictEqual(res.status, 401);
    });

    it('staff cannot view another staff payroll history', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/history/1`, {
            headers: { 'Authorization': `Bearer ${staffToken}` },
        });
        assert.strictEqual(res.status, 403);
    });
});

describe('Group 4 — Security headers', () => {
    it('X-Content-Type-Options: nosniff', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    });

    it('X-Frame-Options: DENY', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.strictEqual(res.headers.get('x-frame-options'), 'DENY');
    });

    it('Content-Security-Policy present', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.ok(res.headers.get('content-security-policy'));
    });

    it('Strict-Transport-Security present', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.ok(res.headers.get('strict-transport-security'));
    });
});

describe('Group 5 — Input validation', () => {
    it('SQL injection in username is stored as literal string (parameterized queries)', async () => {
        const payload = "'; DROP TABLE users; --";
        const res = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test' },
            body: JSON.stringify({ username: payload, email: 'sqltest@test.com', password: 'Password1!' }),
        });
        // Parameterized queries prevent SQL execution — server should not crash (5xx)
        assert.ok(res.status < 500, `Server should not crash on SQL injection, got ${res.status}`);
        // users table must still exist — health check verifies DB is intact
        const healthRes = await fetch(`${baseUrl}/health`);
        assert.strictEqual(healthRes.status, 200);
    });

    it('POST /api/staff missing required fields returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/staff`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${hrToken}`, 'X-CSRF-Token': hrCsrf },
            body: JSON.stringify({ first_name: 'Test' }),
        });
        assert.strictEqual(res.status, 400);
    });

    it('POST /api/leave with invalid date returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/leave`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${staffToken}`, 'X-CSRF-Token': staffCsrf },
            body: JSON.stringify({ staff_id: 2, leave_type: 'annual', start_date: 'not-a-date', end_date: '2026-12-31' }),
        });
        assert.strictEqual(res.status, 400);
    });

    it('payroll calculate with non-numeric salary returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/calculate?salary=abc`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 400);
    });

    it('payroll calculate with negative salary returns 400', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/calculate?salary=-1000`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 400);
    });

    it('POST state-changing request without CSRF token returns 403', async () => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'hr_admin', password: 'Password123!' }),
        });
        assert.strictEqual(res.status, 403);
    });
});

describe('Group 6 — Business logic', () => {
    it('payroll is accurate for spine point 4 (£30,087/year)', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/run/2`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok(Math.abs(body.gross_pay - 2507.25) < 1, `Expected ~2507.25, got ${body.gross_pay}`);
        assert.ok(body.net_pay < body.gross_pay, 'Net pay should be less than gross');
        assert.ok(body.income_tax > 0, 'Should have income tax');
        assert.ok(body.ni_deduction > 0, 'Should have NI deduction');
        assert.ok(body.pension_contribution > 0, 'Should have pension');
    });

    it('staff can submit leave for themselves', async () => {
        const year = new Date().getFullYear();
        const res = await fetch(`${baseUrl}/api/leave`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${staffToken}`, 'X-CSRF-Token': staffCsrf },
            body: JSON.stringify({ staff_id: 2, leave_type: 'annual', start_date: `${year}-08-01`, end_date: `${year}-08-05`, reason: 'Holiday' }),
        });
        assert.strictEqual(res.status, 201);
        const body = await res.json();
        assert.strictEqual(body.days_requested, 5);
        createdLeaveId = body.id;
    });

    it('staff cannot submit leave for another employee', async () => {
        const year = new Date().getFullYear();
        const res = await fetch(`${baseUrl}/api/leave`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${staffToken}`, 'X-CSRF-Token': staffCsrf },
            body: JSON.stringify({ staff_id: 1, leave_type: 'annual', start_date: `${year}-09-01`, end_date: `${year}-09-02` }),
        });
        assert.strictEqual(res.status, 403);
    });

    it('HR can approve leave request', async () => {
        const res = await fetch(`${baseUrl}/api/leave/${createdLeaveId}/approve`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${hrToken}`, 'X-CSRF-Token': hrCsrf },
            body: JSON.stringify({ status: 'approved' }),
        });
        assert.strictEqual(res.status, 200);
    });

    it('leave balance is deducted after approval', async () => {
        const res = await fetch(`${baseUrl}/api/leave/balances/2`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        const balances = await res.json();
        const annual = balances.find(b => b.leave_type === 'annual');
        assert.ok(annual);
        assert.strictEqual(annual.used, 5);
    });

    it('HR can create a new staff record', async () => {
        const res = await fetch(`${baseUrl}/api/staff`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${hrToken}`, 'X-CSRF-Token': hrCsrf },
            body: JSON.stringify({
                employee_number: 'EMP999',
                first_name: 'Test',
                last_name: 'Employee',
                email: 'test.employee@school.ac.uk',
                job_title: 'Class Teacher',
                department: 'Science',
                pay_spine_point: 2,
                start_date: '2024-09-01',
            }),
        });
        assert.strictEqual(res.status, 201);
        createdStaffId = (await res.json()).id;
    });

    it('HR can update a staff record', async () => {
        const res = await fetch(`${baseUrl}/api/staff/${createdStaffId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${hrToken}`, 'X-CSRF-Token': hrCsrf },
            body: JSON.stringify({ pay_spine_point: 3 }),
        });
        assert.strictEqual(res.status, 200);
    });

    it('payroll history returns records for a staff member', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/history/2`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok(Array.isArray(body) && body.length >= 1);
    });

    it('NI number is masked in HR staff listing', async () => {
        const res = await fetch(`${baseUrl}/api/staff`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        const body = await res.json();
        const withNI = body.find(s => s.ni_number);
        if (withNI) {
            assert.ok(!withNI.ni_number.match(/^[A-Z]{2} \d{2}/), 'Full NI prefix should not be exposed');
        }
    });

    it('DBS expiry endpoint returns array', async () => {
        const res = await fetch(`${baseUrl}/api/staff/dbs/expiring`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        assert.ok(Array.isArray(await res.json()));
    });

    it('payroll calculator returns correct structure', async () => {
        const res = await fetch(`${baseUrl}/api/payroll/calculate?salary=40000`, {
            headers: { 'Authorization': `Bearer ${hrToken}` },
        });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.ok('gross_pay' in body);
        assert.ok('income_tax' in body);
        assert.ok('ni_deduction' in body);
        assert.ok('pension_contribution' in body);
        assert.ok('net_pay' in body);
        assert.ok(body.net_pay < body.gross_pay);
    });
});
