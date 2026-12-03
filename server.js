require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const connectDB = require('./config/db');
const User = require('./models/User');
const Order = require('./models/Order');
const Inventory = require('./models/Inventory');

const app = express();

async function seedInitialData() {
  try {
    const passwordHash = await bcrypt.hash('123', 10);
    const defaultUsers = [
      { name: 'Demo Customer', email: 'customer@logistics.com', passwordHash, role: 'customer' },
      { name: 'Operations Staff', email: 'ops@logistics.com', passwordHash, role: 'operations' },
      { name: 'Warehouse Staff', email: 'wh@logistics.com', passwordHash, role: 'warehouse' },
      { name: 'VAN-01 Driver', email: 'driver@logistics.com', passwordHash, role: 'driver' },
      { name: 'System Admin', email: 'admin@logistics.com', passwordHash, role: 'admin' }
    ];

    for (const u of defaultUsers) {
      await User.updateOne({ email: u.email }, { $setOnInsert: u }, { upsert: true });
    }

    const orderCount = await Order.countDocuments();
    if (orderCount === 0) {
      const customer = await User.findOne({ email: 'customer@logistics.com' });
      await Inventory.updateOne(
        { itemCode: 'PARCEL-KIT' },
        { $set: { itemName: 'Standard Parcel Kit', availableKits: 18 } },
        { upsert: true }
      );

      await Order.create({
        trackingNumber: 'LT-F3D234493D014B548CC3',
        customerId: customer._id,
        senderName: 'Demo Customer',
        receiverName: 'Demo recipient',
        receiverPhone: '+852 9123 4567',
        district: 'Kwun Tong',
        destinationAddress: '16 Hoi Yuen Road, Kwun Tong, Kowloon',
        quantity: 2,
        paymentStatus: 'Paid',
        status: 'Approved',
        trackingLogs: [
          {
            status: 'Pending',
            location: 'Kwun Tong',
            note: 'Order received. Stock reserved.',
            timestamp: new Date(Date.now() - 60 * 1000)
          },
          {
            status: 'Approved',
            location: 'Operations Hub',
            note: 'Operations approved the shipment.',
            timestamp: new Date()
          }
        ]
      });
      console.log('Seeded default accounts, inventory (18 kits remaining), and sample shipment LT-F3D234493D014B548CC3.');
    } else {
      await Inventory.updateOne(
        { itemCode: 'PARCEL-KIT' },
        { $setOnInsert: { itemName: 'Standard Parcel Kit', availableKits: 20 } },
        { upsert: true }
      );
    }
  } catch (err) {
    console.error('Seed error:', err.message);
  }
}

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/warehouse', require('./routes/warehouseRoutes'));
app.use('/api/driver', require('./routes/driverRoutes'));

if (require.main === module) {
  connectDB().then(() => seedInitialData());
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`LogiTrack server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, seedInitialData };