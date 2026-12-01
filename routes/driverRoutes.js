const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const User = require('../models/User');

// 營運中心指派司機
router.put('/assign', async (req, res) => {
  try {
    const { trackingNumber, driverId } = req.body;
    const driver = await User.findById(driverId);
    if (!driver) return res.status(404).json({ error: '找不到此司機' });

    const order = await Order.findOneAndUpdate(
      { trackingNumber },
      { 
        assignedDriver: driver._id,
        status: 'In_Transit',
        $push: { 
          trackingLogs: { 
            status: 'In_Transit', 
            location: 'Out for Delivery', 
            note: `已裝車並由司機 ${driver.name} 開始派送` 
          } 
        }
      },
      { new: true }
    );
    if (!order) return res.status(404).json({ error: '找不到此訂單' });
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 取得特定司機的派送任務
router.get('/tasks/:driverId', async (req, res) => {
  try {
    const tasks = await Order.find({ assignedDriver: req.params.driverId, status: 'In_Transit' });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 司機完成送達並上傳電子簽名
router.put('/deliver/:trackingNumber', async (req, res) => {
  try {
    const { podSignature } = req.body;
    const order = await Order.findOneAndUpdate(
      { trackingNumber: req.params.trackingNumber },
      {
        status: 'Delivered',
        podSignature,
        $push: { 
          trackingLogs: { 
            status: 'Delivered', 
            location: 'Destination', 
            note: '收件人已電子簽收' 
          } 
        }
      },
      { new: true }
    );
    if (!order) return res.status(404).json({ error: '找不到此訂單' });
    res.json({ message: '已確認送達', order });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;