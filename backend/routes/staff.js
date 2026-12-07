const express = require('express');
const { getDb } = require('../db/init');
const { authenticate, authorize, auditLog } = require('../middleware/auth');

const router = express.Router();

function maskNI(record) {
    if (record && record.ni_number) {
        record.ni_number = '** ** ** ' + record.ni_number.slice(-2);
    }
    return record;
}

// GET /api/staff/dbs/expiring — must be before /:id route
router.get('/dbs/expiring', authenticate, authorize('hr', 'headteacher'), (req, res) => {
    const db = getDb();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 90);
    const records = db.prepare(`
        SELECT id, employee_number, first_name, last_name, job_title, dbs_expiry
        FROM staff
        WHERE is_active = 1 AND dbs_expiry IS NOT NULL AND dbs_expiry <= ?
        ORDER BY dbs_expiry ASC
    `).all(cutoff.toISOString().slice(0, 10));
    res.json(records);
});

// GET /api/staff
router.get('/', authenticate, (req, res) => {
    const db = getDb();
    if (req.user.role === 'hr' || req.user.role === 'headteacher') {
        const staff = db.prepare(`
            SELECT s.*, p.annual_salary
            FROM staff s
            LEFT JOIN pay_spine p ON s.pay_spine_point = p.point
            WHERE s.is_active = 1
            ORDER BY s.last_name, s.first_name
        `).all();
        return res.json(staff.map(maskNI));
    }
    if (!req.user.staffId) return res.status(403).json({ error: 'No staff record linked to your account' });
    const record = db.prepare(`
        SELECT s.*, p.annual_salary
        FROM staff s
        LEFT JOIN pay_spine p ON s.pay_spine_point = p.point
        WHERE s.id = ?
    `).get(req.user.staffId);
    if (!record) return res.status(404).json({ error: 'Staff record not found' });
    delete record.annual_salary;
    delete record.ni_number;
    res.json([record]);
});

// GET /api/staff/:id
router.get('/:id', authenticate, auditLog('view', 'staff'), (req, res) => {
    const db = getDb();
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });

    if (req.user.role !== 'hr' && req.user.role !== 'headteacher' && req.user.staffId !== id) {
        return res.status(403).json({ error: 'Access denied' });
    }

    const record = db.prepare(`
        SELECT s.*, p.annual_salary, p.description as pay_description
        FROM staff s
        LEFT JOIN pay_spine p ON s.pay_spine_point = p.point
        WHERE s.id = ?
    `).get(id);
    if (!record) return res.status(404).json({ error: 'Staff member not found' });

    if (req.user.role !== 'hr' && req.user.role !== 'headteacher') {
        delete record.annual_salary;
        delete record.pay_description;
        delete record.ni_number;
    } else {
        maskNI(record);
    }

    res.json(record);
});

// POST /api/staff
router.post('/', authenticate, authorize('hr', 'headteacher'), auditLog('create', 'staff'), (req, res) => {
    const { employee_number, first_name, last_name, email, job_title, department,
            contract_type, pay_spine_point, ni_number, dbs_number, dbs_expiry,
            qts_status, start_date } = req.body || {};

    if (!employee_number || !first_name || !last_name || !email || !job_title || !department || !start_date) {
        return res.status(400).json({ error: 'Missing required fields: employee_number, first_name, last_name, email, job_title, department, start_date' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email' });
    }
    const spinePoint = parseInt(pay_spine_point) || 1;
    if (spinePoint < 1 || spinePoint > 14) return res.status(400).json({ error: 'Invalid pay spine point (1-14)' });

    const db = getDb();
    try {
        const result = db.prepare(`
            INSERT INTO staff (employee_number, first_name, last_name, email, job_title, department,
                               contract_type, pay_spine_point, ni_number, dbs_number, dbs_expiry,
                               qts_status, start_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(employee_number, first_name.trim(), last_name.trim(), email.toLowerCase(),
               job_title.trim(), department.trim(), contract_type || 'permanent', spinePoint,
               ni_number || null, dbs_number || null, dbs_expiry || null,
               qts_status || 'not_applicable', start_date);
        res.status(201).json({ id: result.lastInsertRowid });
    } catch (err) {
        if (err.message.includes('UNIQUE')) return res.status(409).json({ error: 'Employee number or email already exists' });
        throw err;
    }
});

// PUT /api/staff/:id
router.put('/:id', authenticate, authorize('hr', 'headteacher'), auditLog('update', 'staff'), (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });

    const db = getDb();
    const existing = db.prepare('SELECT id FROM staff WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Staff member not found' });

    const { job_title, department, contract_type, pay_spine_point, dbs_number, dbs_expiry, qts_status, end_date } = req.body || {};
    const spinePoint = pay_spine_point ? parseInt(pay_spine_point) : undefined;
    if (spinePoint !== undefined && (spinePoint < 1 || spinePoint > 14)) {
        return res.status(400).json({ error: 'Invalid pay spine point (1-14)' });
    }

    db.prepare(`
        UPDATE staff SET
            job_title = COALESCE(?, job_title),
            department = COALESCE(?, department),
            contract_type = COALESCE(?, contract_type),
            pay_spine_point = COALESCE(?, pay_spine_point),
            dbs_number = COALESCE(?, dbs_number),
            dbs_expiry = COALESCE(?, dbs_expiry),
            qts_status = COALESCE(?, qts_status),
            end_date = COALESCE(?, end_date),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(job_title || null, department || null, contract_type || null,
           spinePoint || null, dbs_number || null, dbs_expiry || null,
           qts_status || null, end_date || null, id);

    res.json({ message: 'Staff record updated' });
});

module.exports = router;
