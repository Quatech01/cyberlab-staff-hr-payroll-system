const express = require('express');
const { getDb } = require('../db/init');
const { authenticate, authorize, auditLog } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
    const db = getDb();
    if (req.user.role === 'hr' || req.user.role === 'headteacher') {
        const requests = db.prepare(`
            SELECT l.*, s.first_name, s.last_name, s.employee_number
            FROM leave_requests l
            JOIN staff s ON l.staff_id = s.id
            ORDER BY l.created_at DESC
        `).all();
        return res.json(requests);
    }
    if (!req.user.staffId) return res.json([]);
    const requests = db.prepare(
        'SELECT * FROM leave_requests WHERE staff_id = ? ORDER BY created_at DESC'
    ).all(req.user.staffId);
    res.json(requests);
});

router.get('/balances/:staffId', authenticate, (req, res) => {
    const staffId = parseInt(req.params.staffId);
    if (isNaN(staffId)) return res.status(400).json({ error: 'Invalid staff ID' });

    if (req.user.role !== 'hr' && req.user.role !== 'headteacher' && req.user.staffId !== staffId) {
        return res.status(403).json({ error: 'Access denied' });
    }

    const db = getDb();
    const year = new Date().getFullYear();
    const balances = db.prepare(
        'SELECT * FROM leave_balances WHERE staff_id = ? AND year = ?'
    ).all(staffId, year);
    res.json(balances);
});

router.post('/', authenticate, (req, res) => {
    const { staff_id, leave_type, start_date, end_date, reason } = req.body || {};

    const targetId = parseInt(staff_id);
    if (isNaN(targetId)) return res.status(400).json({ error: 'Invalid staff ID' });

    if (req.user.role !== 'hr' && req.user.role !== 'headteacher' && req.user.staffId !== targetId) {
        return res.status(403).json({ error: 'You can only submit requests for yourself' });
    }

    if (!leave_type || !start_date || !end_date) {
        return res.status(400).json({ error: 'leave_type, start_date, end_date required' });
    }
    const validTypes = ['annual', 'sick', 'cpd', 'unpaid'];
    if (!validTypes.includes(leave_type)) return res.status(400).json({ error: 'Invalid leave type' });

    const start = new Date(start_date);
    const end = new Date(end_date);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return res.status(400).json({ error: 'Invalid dates' });
    if (end < start) return res.status(400).json({ error: 'End date must be after start date' });

    const days = Math.round((end - start) / 86400000) + 1;

    const db = getDb();
    const staffMember = db.prepare('SELECT id FROM staff WHERE id = ?').get(targetId);
    if (!staffMember) return res.status(404).json({ error: 'Staff member not found' });

    if (leave_type !== 'unpaid') {
        const year = start.getFullYear();
        const balance = db.prepare(
            'SELECT entitlement, used FROM leave_balances WHERE staff_id = ? AND leave_type = ? AND year = ?'
        ).get(targetId, leave_type, year);
        if (balance && (balance.used + days) > balance.entitlement) {
            return res.status(400).json({ error: `Insufficient ${leave_type} leave balance` });
        }
    }

    const result = db.prepare(`
        INSERT INTO leave_requests (staff_id, leave_type, start_date, end_date, days_requested, reason, status)
        VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `).run(targetId, leave_type, start_date, end_date, days, reason || null);

    res.status(201).json({ id: result.lastInsertRowid, days_requested: days });
});

router.put('/:id/approve', authenticate, authorize('hr', 'headteacher'), auditLog('approve', 'leave'), (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });

    const { status } = req.body || {};
    if (!['approved', 'rejected'].includes(status)) {
        return res.status(400).json({ error: 'Status must be approved or rejected' });
    }

    const db = getDb();
    const request = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id);
    if (!request) return res.status(404).json({ error: 'Leave request not found' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Request already processed' });

    db.prepare(`
        UPDATE leave_requests SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(status, req.user.id, id);

    if (status === 'approved' && request.leave_type !== 'unpaid') {
        const year = new Date(request.start_date).getFullYear();
        db.prepare(`
            UPDATE leave_balances SET used = used + ? WHERE staff_id = ? AND leave_type = ? AND year = ?
        `).run(request.days_requested, request.staff_id, request.leave_type, year);
    }

    res.json({ message: `Leave request ${status}` });
});

module.exports = router;
