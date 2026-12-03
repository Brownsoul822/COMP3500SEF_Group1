const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const User = require('../models/User');
const { verifyToken, requireRole } = require('../middleware/auth');

// Operations: dispatch order to a driver
router.put('/assign', verifyToken, requireRole('operations', 'admin'), async (req, res) => {
  try {
    const { trackingNumber, driverId } = req.body;
    const driver = await User.findOne({ _id: driverId, role: 'driver' });
    if (!driver) return res.status(404).json({ error: 'Selected driver not found.' });

    const order = await Order.findOne({ trackingNumber });
    if (!order) return res.status(404).json({ error: 'Shipment not found.' });
    if (!['Approved', 'Processing'].includes(order.status)) {
      return res.status(400).json({ error: 'Shipment must be Approved or Processing before dispatch.' });
    }

    const etaTime = new Date(Date.now() + 45 * 60 * 1000).toLocaleTimeString('en-HK', {
      hour: '2-digit',
      minute: '2-digit'
    });
    const etaLabel = `${etaTime} — Estimated arrival (demo route)`;

    order.assignedDriver = driver._id;
    order.status = 'Dispatched';
    order.estimatedArrival = etaLabel;
    order.trackingLogs.push({
      status: 'Dispatched',
      location: `In Transit to ${order.district}`,
      note: `Dispatched with ${driver.name} (VAN-01). ${etaLabel}.`
    });

    await order.save();
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Driver: complete delivery & upload POD signature (only for assigned driver)
router.put('/deliver/:trackingNumber', verifyToken, requireRole('driver', 'admin'), async (req, res) => {
  try {
    const { podSignature } = req.body;
    if (!podSignature) return res.status(400).json({ error: 'Electronic POD signature is required.' });

    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber });
    if (!order) return res.status(404).json({ error: 'Shipment not found.' });

    if (req.user.role === 'driver' && String(order.assignedDriver) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Forbidden: you can only update shipments assigned to you.' });
    }
    if (order.status !== 'Dispatched') {
      return res.status(400).json({ error: 'Only Dispatched shipments can be marked as Delivered.' });
    }

    order.status = 'Delivered';
    order.podSignature = podSignature;
    order.trackingLogs.push({
      status: 'Delivered',
      location: order.district,
      note: 'Delivered. Electronic signature captured.'
    });

    await order.save();
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;