const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const Order = require('../models/Order');
const Inventory = require('../models/Inventory');
const { verifyToken, requireRole } = require('../middleware/auth');

function generateTrackingId() {
  return 'LT-' + crypto.randomBytes(6).toString('hex').toUpperCase();
}

// Public: get current available inventory
router.get('/inventory', async (req, res) => {
  try {
    let inv = await Inventory.findOne({ itemCode: 'PARCEL-KIT' });
    if (!inv) inv = await Inventory.create({ itemCode: 'PARCEL-KIT', availableKits: 20 });
    res.json({ itemName: inv.itemName, availableKits: inv.availableKits });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public: sanitized parcel tracking (no private address or signature exposed)
router.get('/track/:trackingNumber', async (req, res) => {
  try {
    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber.trim().toUpperCase() });
    if (!order) return res.status(404).json({ error: 'Shipment not found. Please check the tracking number.' });

    res.json({
      trackingNumber: order.trackingNumber,
      district: order.district,
      quantity: order.quantity,
      status: order.status,
      estimatedArrival: order.estimatedArrival,
      packingReadyAt: order.packingReadyAt,
      trackingLogs: order.trackingLogs.map(log => ({
        status: log.status,
        location: log.location,
        note: log.note,
        timestamp: log.timestamp
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Authenticated: get orders filtered by role
router.get('/', verifyToken, async (req, res) => {
  try {
    let filter = {};
    if (req.user.role === 'customer') {
      filter = { customerId: req.user.id };
    } else if (req.user.role === 'driver') {
      filter = { assignedDriver: req.user.id };
    }
    const orders = await Order.find(filter).populate('assignedDriver', 'name email').sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Customer or Operations: create shipment & reserve inventory
router.post('/', verifyToken, requireRole('customer', 'operations', 'admin'), async (req, res) => {
  try {
    const { senderName, receiverName, receiverPhone, district, destinationAddress, quantity, paymentSuccess } = req.body;
    const qty = parseInt(quantity, 10);

    if (!receiverName || !receiverPhone || !district || !destinationAddress || !qty || qty < 1) {
      return res.status(400).json({ error: 'Please fill in all recipient, district, address, and quantity fields.' });
    }
    if (paymentSuccess === false) {
      return res.status(402).json({ error: 'Simulated payment failed. Order was not placed.' });
    }

    // Atomically decrement inventory if enough kits exist
    const inv = await Inventory.findOneAndUpdate(
      { itemCode: 'PARCEL-KIT', availableKits: { $gte: qty } },
      { $inc: { availableKits: -qty } },
      { new: true }
    );

    if (!inv) {
      return res.status(400).json({ error: 'Insufficient inventory kits available for this order.' });
    }

    const trackingNumber = generateTrackingId();
    const order = await Order.create({
      trackingNumber,
      customerId: req.user.role === 'customer' ? req.user.id : null,
      senderName: senderName || req.user.name || 'Customer',
      receiverName,
      receiverPhone,
      district,
      destinationAddress,
      quantity: qty,
      paymentStatus: 'Paid',
      status: 'Pending',
      trackingLogs: [
        {
          status: 'Pending',
          location: district,
          note: `Order received. Stock reserved (${qty} kit(s)).`
        }
      ]
    });

    res.status(201).json({ order, availableKits: inv.availableKits });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Operations / Admin: approve a Pending shipment
router.put('/:trackingNumber/approve', verifyToken, requireRole('operations', 'admin'), async (req, res) => {
  try {
    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber });
    if (!order) return res.status(404).json({ error: 'Shipment not found.' });
    if (order.status !== 'Pending') {
      return res.status(400).json({ error: `Cannot approve shipment in ${order.status} status.` });
    }

    order.status = 'Approved';
    order.trackingLogs.push({
      status: 'Approved',
      location: 'Operations Hub',
      note: 'Operations approved the shipment.'
    });
    await order.save();
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Customer / Operations / Admin: cancel order & restore reserved stock
router.put('/:trackingNumber/cancel', verifyToken, requireRole('customer', 'operations', 'admin'), async (req, res) => {
  try {
    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber });
    if (!order) return res.status(404).json({ error: 'Shipment not found.' });

    if (req.user.role === 'customer' && String(order.customerId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You can only cancel your own shipments.' });
    }
    if (['Dispatched', 'Delivered', 'Cancelled'].includes(order.status)) {
      return res.status(400).json({ error: `Cannot cancel shipment once it is ${order.status}.` });
    }

    order.status = 'Cancelled';
    order.paymentStatus = 'Refunded';
    order.trackingLogs.push({
      status: 'Cancelled',
      location: 'System',
      note: `Order cancelled. ${order.quantity} kit(s) returned to inventory.`
    });
    await order.save();

    const inv = await Inventory.findOneAndUpdate(
      { itemCode: 'PARCEL-KIT' },
      { $inc: { availableKits: order.quantity } },
      { new: true }
    );

    res.json({ order, availableKits: inv ? inv.availableKits : null });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;