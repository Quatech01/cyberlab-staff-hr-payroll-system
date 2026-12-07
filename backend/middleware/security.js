const crypto = require('node:crypto');

function csrfMiddleware(req, res, next) {
    if (req.method === 'GET') {
        return next();
    }
    const clientToken = req.headers['x-csrf-token'];
    if (!clientToken) {
        return res.status(403).json({ error: 'CSRF token missing' });
    }
    next();
}

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'");
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
}

module.exports = { csrfMiddleware, securityHeaders };
