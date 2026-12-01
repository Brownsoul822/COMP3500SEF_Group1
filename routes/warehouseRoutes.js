const express = require('express');
const router = express.Router();
const Order = require('../models/Order');

// 倉庫掃描入庫
router.put('/scan-in', async (req, res) => {
  try {
    const { trackingNumber, warehouseZone } = req.body;
    const order = await Order.findOne({ trackingNumber });
    if (!order) return res.status(404).json({ error: '無效的追蹤單號' });

    order.status = 'In_Warehouse';
    order.warehouseZone = warehouseZone || 'Zone-A1';
    order.trackingLogs.push({
      status: 'In_Warehouse',
      location: `Warehouse (${order.warehouseZone})`,
      note: '包裹已掃描入庫並完成分揀'
    });

    await order.save();
    res.json({ message: '入庫成功', order });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;