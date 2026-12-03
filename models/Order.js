const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  trackingNumber: { type: String, required: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  senderName: { type: String, required: true },
  receiverName: { type: String, required: true },
  receiverPhone: { type: String, required: true },
  district: { type: String, required: true },
  destinationAddress: { type: String, required: true },
  itemName: { type: String, default: 'Standard Parcel Kit' },
  quantity: { type: Number, required: true, min: 1 },
  paymentStatus: { type: String, enum: ['Paid', 'Refunded'], default: 'Paid' },
  status: {
    type: String,
    enum: ['Pending', 'Approved', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'],
    default: 'Pending'
  },
  warehouseZone: { type: String, default: 'Unassigned' },
  packingReadyAt: { type: Date, default: null },
  assignedDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  estimatedArrival: { type: String, default: null },
  podSignature: { type: String, default: null },
  trackingLogs: [
    {
      status: String,
      location: String,
      note: String,
      timestamp: { type: Date, default: Date.now }
    }
  ]
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);