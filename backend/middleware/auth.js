const jwt = require('jsonwebtoken');
const { getDb } = require('../db/init');

const JWT_SECRET = process.env.JWT_SECRET || 'cyberlab-dev-secret-change-in-prod';

function authenticate(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Missing or invalid Authorization header' });
    }
    const token = authHeader.slice(7);
    try {
        const payload = jwt.verify(token, JWT_SECRET);
        req.user = payload;
        next();
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

function authorize(...roles) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Insufficient permissions' });
        }
        next();
    };
}

function auditLog(action, resource) {
    return (req, res, next) => {
        const db = getDb();
        const userId = req.user ? req.user.id : null;
        const resourceId = req.params.id ? parseInt(req.params.id) : null;
        db.prepare(
            'INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address) VALUES (?, ?, ?, ?, ?)'
        ).run(userId, action, resource, resourceId, req.ip || 'unknown');
        next();
    };
}

module.exports = { authenticate, authorize, auditLog, JWT_SECRET };
