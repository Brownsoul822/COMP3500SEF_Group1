const mongoose = require('mongoose');

const trackingLogSchema = new mongoose.Schema({
  status: { type: String, required: true },
  location: { type: String, required: true },
  note: { type: String },
  timestamp: { type: Date, default: Date.now }
});

const orderSchema = new mongoose.Schema({
  trackingNumber: { type: String, required: true, unique: true },
  senderName: { type: String, required: true },
  receiverName: { type: String, required: true },
  destinationAddress: { type: String, required: true },
  weightKg: { type: Number, required: true },
  warehouseZone: { type: String, default: 'Unassigned' },
  assignedDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  status: { 
    type: String, 
    enum: ['Created', 'In_Warehouse', 'In_Transit', 'Delivered', 'Failed'], 
    default: 'Created' 
  },
  podSignature: { type: String, default: null }, // 電子簽收 Base64 圖片
  trackingLogs: [trackingLogSchema]
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);