const express = require('express');
const rateLimit = require('express-rate-limit');
const path = require('node:path');
const { getDb } = require('./db/init');
const { securityHeaders, csrfMiddleware } = require('./middleware/security');

const app = express();

app.use(express.json({ limit: '10kb' }));
app.use(securityHeaders);

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many requests' }, standardHeaders: true, legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 100, message: { error: 'Too many requests' }, standardHeaders: true, legacyHeaders: false });

app.use('/api/auth', authLimiter);
app.use('/api/', apiLimiter);
app.use('/api/', csrfMiddleware);

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/staff', require('./routes/staff'));
app.use('/api/leave', require('./routes/leave'));
app.use('/api/payroll', require('./routes/payroll'));

app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
        res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
    }
});

function start(port = 3000) {
    return new Promise((resolve) => {
        const server = app.listen(port, '127.0.0.1', () => resolve(server));
    });
}

module.exports = { app, start };

if (require.main === module) {
    getDb();
    start(3000).then(() => console.log('Staff HR & Payroll System running on http://127.0.0.1:3000'));
}
