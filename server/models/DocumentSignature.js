const mongoose = require('mongoose');

const documentSignatureSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Signature name is required'],
    trim: true,
    maxlength: [120, 'Signature name cannot exceed 120 characters']
  },
  imageUrl: {
    type: String,
    required: [true, 'Signature image is required'],
    trim: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('DocumentSignature', documentSignatureSchema);
