const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema({
  itemCode: { type: String, default: 'PARCEL-KIT', unique: true },
  itemName: { type: String, default: 'Standard Parcel Kit' },
  availableKits: { type: Number, default: 20, min: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Inventory', inventorySchema);