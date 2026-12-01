const express = require('express');
const router = express.Router();
const Order = require('../models/Order');

// 取得所有訂單 (營運中心 & 管理員用)
router.get('/', async (req, res) => {
  try {
    const orders = await Order.find().populate('assignedDriver', 'name').sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 建立新訂單
router.post('/', async (req, res) => {
  try {
    const { senderName, receiverName, destinationAddress, weightKg } = req.body;
    const trackingNumber = 'LOG-' + Date.now().toString().slice(-6);

    const newOrder = await Order.create({
      trackingNumber,
      senderName,
      receiverName,
      destinationAddress,
      weightKg,
      trackingLogs: [{ status: 'Created', location: 'Operations Center', note: '訂單已建立' }]
    });

    res.status(201).json(newOrder);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 公開查詢單一物流追蹤號碼
router.get('/track/:trackingNumber', async (req, res) => {
  try {
    const order = await Order.findOne({ trackingNumber: req.params.trackingNumber });
    if (!order) return res.status(404).json({ error: '找不到此追蹤單號' });
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;