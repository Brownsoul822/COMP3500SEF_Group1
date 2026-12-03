const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const { verifyToken, requireRole } = require('../middleware/auth');

// Warehouse: scan in and start processing timer (persists packingReadyAt)
router.put('/process/:trackingNumber', verifyToken, requireRole('warehouse', 'admin'), async (req, res) => {
  try {
    const { warehouseZone, prepMinutes } = req.body;
    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber });
    if (!order) return res.status(404).json({ error: 'Shipment not found.' });

    if (!['Approved', 'Processing'].includes(order.status)) {
      return res.status(400).json({ error: 'Shipment must be Approved by Operations before warehouse processing.' });
    }

    const minutes = prepMinutes !== undefined ? Number(prepMinutes) : 15;
    order.status = 'Processing';
    order.warehouseZone = warehouseZone || 'Zone-A1';
    order.packingReadyAt = new Date(Date.now() + minutes * 60 * 1000);
    order.trackingLogs.push({
      status: 'Processing',
      location: `Warehouse (${order.warehouseZone})`,
      note: `Parcel scanned into ${order.warehouseZone}. Packing started.`
    });

    await order.save();
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;