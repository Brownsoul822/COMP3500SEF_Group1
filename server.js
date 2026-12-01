require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const connectDB = require('./config/db');
const User = require('./models/User');
const Order = require('./models/Order');

const app = express();

// 自動初始化預設測試資料 (Seed Data)
async function seedInitialData() {
  try {
    const userCount = await User.countDocuments();
    if (userCount === 0) {
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash('123', salt);
      await User.insertMany([
        { name: 'Testing Driver', email: 'driver@logistics.com', passwordHash, role: 'driver' },
        { name: 'Operations Staff', email: 'ops@logistics.com', passwordHash, role: 'operations' },
        { name: 'Warehouse Staff', email: 'wh@logistics.com', passwordHash, role: 'warehouse' },
        { name: 'System Admin', email: 'admin@logistics.com', passwordHash, role: 'admin' }
      ]);
      console.log('已自動建立 4 個預設測試帳號 (密碼皆為 123)');
    }

    const orderCount = await Order.countDocuments();
    if (orderCount === 0) {
      await Order.create({
        trackingNumber: 'LOG-123456',
        senderName: '觀塘電子中心',
        receiverName: '陳小姐',
        destinationAddress: '九龍灣宏開道 16 號',
        weightKg: 2.5,
        status: 'Created',
        trackingLogs: [{ status: 'Created', location: 'Operations Center', note: '系統示範訂單已建立' }]
      });
      console.log('已自動建立預設示範訂單: LOG-123456');
    }
  } catch (err) {
    console.error('初始化資料失敗:', err.message);
  }
}

// 連線 MongoDB 並初始化資料
connectDB().then(() => {
  seedInitialData();
});

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/warehouse', require('./routes/warehouseRoutes'));
app.use('/api/driver', require('./routes/driverRoutes'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`物流系統伺服器運行中: http://localhost:${PORT}`);
});