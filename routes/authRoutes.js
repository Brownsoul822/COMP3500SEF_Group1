const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { verifyToken, requireRole } = require('../middleware/auth');

const SECRET = () => process.env.JWT_SECRET || 'logistics_super_secret_key_2026';

// Public registration -> strictly creates 'customer' role
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ error: 'Email is already registered.' });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email, passwordHash, role: 'customer' });

    const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, SECRET(), { expiresIn: '1d' });
    res.status(201).json({ message: 'Customer account created.', token, role: user.role, name: user.name, userId: user._id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Standard login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ error: 'Invalid email or password.' });

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) return res.status(400).json({ error: 'Invalid email or password.' });

    const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, SECRET(), { expiresIn: '1d' });
    res.json({ token, role: user.role, name: user.name, userId: user._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Instant Teacher Demo session switcher
router.post('/demo-session', async (req, res) => {
  try {
    const { role } = req.body;
    const emailMap = {
      customer: 'customer@logistics.com',
      operations: 'ops@logistics.com',
      warehouse: 'wh@logistics.com',
      driver: 'driver@logistics.com',
      admin: 'admin@logistics.com'
    };
    const user = await User.findOne({ email: emailMap[role] });
    if (!user) return res.status(404).json({ error: 'Demo account not found.' });

    const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, SECRET(), { expiresIn: '1d' });
    res.json({ token, role: user.role, name: user.name, userId: user._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: list all users
router.get('/users', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const users = await User.find().select('-passwordHash').sort({ createdAt: 1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: assign/update staff roles
router.put('/users/:id/role', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { role } = req.body;
    const validRoles = ['customer', 'operations', 'warehouse', 'driver', 'admin'];
    if (!validRoles.includes(role)) return res.status(400).json({ error: 'Invalid role.' });

    const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true }).select('-passwordHash');
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ message: 'User role updated.', user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Operations & Admin: list drivers
router.get('/drivers', verifyToken, requireRole('operations', 'admin'), async (req, res) => {
  try {
    const drivers = await User.find({ role: 'driver' }).select('_id name email');
    res.json(drivers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;