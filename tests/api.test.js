require('dotenv').config();
const assert = require('assert');
const mongoose = require('mongoose');
const { app, seedInitialData } = require('../server');
const Inventory = require('../models/Inventory');
const Order = require('../models/Order');

async function runTests() {
  await mongoose.connect(process.env.MONGO_URI);
  await seedInitialData();

  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthorized order creation must fail (401)
    const unauthRes = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receiverName: 'Test', receiverPhone: '12345678', district: 'Kwun Tong', destinationAddress: 'Test St', quantity: 1 })
    });
    assert.strictEqual(unauthRes.status, 401, 'Expected 401 when missing JWT');

    // 2. Customer demo login & inventory reservation (20 -> 15 kits)
    await Inventory.updateOne({ itemCode: 'PARCEL-KIT' }, { $set: { availableKits: 20 } }, { upsert: true });
    const loginRes = await fetch(`${base}/api/auth/demo-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'customer' })
    });
    const { token } = await loginRes.json();

    const orderRes = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        receiverName: 'Chan Tai Man',
        receiverPhone: '+852 9876 5432',
        district: 'Kwun Tong',
        destinationAddress: '16 Hoi Yuen Road',
        quantity: 5,
        paymentSuccess: true
      })
    });
    assert.strictEqual(orderRes.status, 201, 'Expected 201 on valid order');
    const created = await orderRes.json();
    assert.strictEqual(created.availableKits, 15, 'Inventory should drop from 20 to 15');

    // 3. Public tracking hides private street address & signature
    const trackRes = await fetch(`${base}/api/orders/track/${created.order.trackingNumber}`);
    const trackData = await trackRes.json();
    assert.strictEqual(trackData.destinationAddress, undefined, 'Public tracking must not expose street address');
    assert.strictEqual(trackData.podSignature, undefined, 'Public tracking must not expose signature');

    // 4. Cancelling order restores inventory (15 -> 20 kits)
    const cancelRes = await fetch(`${base}/api/orders/${created.order.trackingNumber}/cancel`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` }
    });
    const cancelled = await cancelRes.json();
    assert.strictEqual(cancelled.availableKits, 20, 'Inventory should restore to 20 after cancellation');

    await Order.deleteOne({ trackingNumber: created.order.trackingNumber });
    console.log('ALL TESTS PASSED (JWT auth, inventory reservation/restoration, public tracking sanitization).');
  } finally {
    server.close();
    await mongoose.disconnect();
  }
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});