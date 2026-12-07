const express = require('express');
const { getDb } = require('../db/init');
const { authenticate, authorize, auditLog } = require('../middleware/auth');

const router = express.Router();

const TAX_PERSONAL_ALLOWANCE = 12570;
const TAX_BASIC_THRESHOLD = 50270;
const TAX_HIGHER_THRESHOLD = 125140;
const NI_PRIMARY_THRESHOLD = 12570;
const NI_UPPER_EARNINGS_LIMIT = 50270;
const TPS_CONTRIBUTION_RATE = 0.0860;

function calculateMonthlyPayroll(annualSalary) {
    const monthly = annualSalary / 12;

    let annualTax = 0;
    const taxable = Math.max(0, annualSalary - TAX_PERSONAL_ALLOWANCE);
    const basicBand = TAX_BASIC_THRESHOLD - TAX_PERSONAL_ALLOWANCE;
    const higherBand = TAX_HIGHER_THRESHOLD - TAX_BASIC_THRESHOLD;
    if (taxable <= basicBand) {
        annualTax = taxable * 0.20;
    } else if (annualSalary <= TAX_HIGHER_THRESHOLD) {
        annualTax = basicBand * 0.20 + (taxable - basicBand) * 0.40;
    } else {
        annualTax = basicBand * 0.20 + higherBand * 0.40 + (annualSalary - TAX_HIGHER_THRESHOLD) * 0.45;
    }
    const monthlyTax = annualTax / 12;

    let annualNI = 0;
    if (annualSalary > NI_PRIMARY_THRESHOLD) {
        const standardBand = Math.min(annualSalary, NI_UPPER_EARNINGS_LIMIT) - NI_PRIMARY_THRESHOLD;
        annualNI += standardBand * 0.08;
        if (annualSalary > NI_UPPER_EARNINGS_LIMIT) {
            annualNI += (annualSalary - NI_UPPER_EARNINGS_LIMIT) * 0.02;
        }
    }
    const monthlyNI = annualNI / 12;
    const monthlyPension = monthly * TPS_CONTRIBUTION_RATE;
    const netPay = monthly - monthlyTax - monthlyNI - monthlyPension;

    return {
        gross_pay: parseFloat(monthly.toFixed(2)),
        income_tax: parseFloat(monthlyTax.toFixed(2)),
        ni_deduction: parseFloat(monthlyNI.toFixed(2)),
        pension_contribution: parseFloat(monthlyPension.toFixed(2)),
        net_pay: parseFloat(netPay.toFixed(2)),
    };
}

router.get('/calculate', authenticate, authorize('hr', 'headteacher'), (req, res) => {
    const annualSalary = parseFloat(req.query.salary);
    if (isNaN(annualSalary) || annualSalary < 0 || annualSalary > 500000) {
        return res.status(400).json({ error: 'Invalid salary amount' });
    }
    res.json(calculateMonthlyPayroll(annualSalary));
});

router.get('/history/:staffId', authenticate, auditLog('view', 'payroll_history'), (req, res) => {
    const staffId = parseInt(req.params.staffId);
    if (isNaN(staffId)) return res.status(400).json({ error: 'Invalid staff ID' });

    if (req.user.role !== 'hr' && req.user.role !== 'headteacher' && req.user.staffId !== staffId) {
        return res.status(403).json({ error: 'Access denied' });
    }

    const db = getDb();
    const history = db.prepare(
        'SELECT * FROM payroll_runs WHERE staff_id = ? ORDER BY pay_period DESC'
    ).all(staffId);
    res.json(history);
});

router.get('/run/:staffId', authenticate, authorize('hr', 'headteacher'), auditLog('run', 'payroll'), (req, res) => {
    const staffId = parseInt(req.params.staffId);
    if (isNaN(staffId)) return res.status(400).json({ error: 'Invalid staff ID' });

    const db = getDb();
    const staffMember = db.prepare(`
        SELECT s.*, p.annual_salary
        FROM staff s
        LEFT JOIN pay_spine p ON s.pay_spine_point = p.point
        WHERE s.id = ?
    `).get(staffId);
    if (!staffMember) return res.status(404).json({ error: 'Staff member not found' });

    const payroll = calculateMonthlyPayroll(staffMember.annual_salary || 0);
    const period = new Date().toISOString().slice(0, 7);

    const result = db.prepare(`
        INSERT INTO payroll_runs (staff_id, pay_period, gross_pay, ni_deduction, income_tax, pension_contribution, net_pay, pay_spine_point)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(staffId, period, payroll.gross_pay, payroll.ni_deduction, payroll.income_tax, payroll.pension_contribution, payroll.net_pay, staffMember.pay_spine_point);

    res.json({
        id: result.lastInsertRowid,
        staff_id: staffId,
        employee_number: staffMember.employee_number,
        name: `${staffMember.first_name} ${staffMember.last_name}`,
        pay_period: period,
        pay_spine_point: staffMember.pay_spine_point,
        annual_salary: staffMember.annual_salary,
        ...payroll,
    });
});

module.exports = router;
module.exports.calculateMonthlyPayroll = calculateMonthlyPayroll;
