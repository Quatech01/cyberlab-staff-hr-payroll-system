const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const { getDb } = require('../db/init');
const { JWT_SECRET } = require('../middleware/auth');

const router = express.Router();
const ACCESS_EXPIRY = '15m';
const REFRESH_EXPIRY_DAYS = 7;

function signAccess(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: ACCESS_EXPIRY, algorithm: 'HS256' });
}

function signRefresh(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: `${REFRESH_EXPIRY_DAYS}d`, algorithm: 'HS256' });
}

router.post('/register', async (req, res) => {
    const { username, email, password } = req.body || {};
    if (!username || typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 50) {
        return res.status(400).json({ error: 'Username must be 3-50 characters' });
    }
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email address' });
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username.trim(), email.trim().toLowerCase());
    if (existing) return res.status(409).json({ error: 'Username or email already in use' });

    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare(
        'INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)'
    ).run(username.trim(), email.trim().toLowerCase(), hash, 'staff');

    res.status(201).json({ id: result.lastInsertRowid, username: username.trim(), role: 'staff' });
});

router.post('/login', async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const payload = { id: user.id, username: user.username, role: user.role, staffId: user.staff_id };
    const accessToken = signAccess(payload);
    const refreshToken = signRefresh({ id: user.id });

    const expiresAt = new Date(Date.now() + REFRESH_EXPIRY_DAYS * 86400000).toISOString();
    db.prepare('INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES (?, ?, ?)').run(user.id, refreshToken, expiresAt);

    const csrfToken = crypto.randomBytes(32).toString('hex');
    res.json({ access_token: accessToken, refresh_token: refreshToken, csrf_token: csrfToken, role: user.role });
});

router.post('/refresh', (req, res) => {
    const { refresh_token } = req.body || {};
    if (!refresh_token) return res.status(400).json({ error: 'Refresh token required' });

    const db = getDb();
    const stored = db.prepare('SELECT * FROM refresh_tokens WHERE token = ? AND revoked = 0').get(refresh_token);
    if (!stored || new Date(stored.expires_at) < new Date()) {
        return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    let payload;
    try {
        payload = jwt.verify(refresh_token, JWT_SECRET);
    } catch {
        return res.status(401).json({ error: 'Invalid refresh token' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'User not found' });

    const accessToken = signAccess({ id: user.id, username: user.username, role: user.role, staffId: user.staff_id });
    res.json({ access_token: accessToken });
});

router.post('/logout', (req, res) => {
    const { refresh_token } = req.body || {};
    if (refresh_token) {
        const db = getDb();
        db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token = ?').run(refresh_token);
    }
    res.json({ message: 'Logged out' });
});

router.get('/me', require('../middleware/auth').authenticate, (req, res) => {
    const db = getDb();
    const user = db.prepare('SELECT id, username, email, role, staff_id FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
});

module.exports = router;
