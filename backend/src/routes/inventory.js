const express = require('express');
const router = express.Router();
const Inventory = require('../models/Inventory');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');

// @route   GET /api/inventory
// @desc    Get inventory of current user center or default blood bank stock
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    let inventory = await Inventory.findOne({ hospital: req.user.id });
    if (!inventory) {
      inventory = await Inventory.findOne();
    }
    if (!inventory) {
      inventory = new Inventory({
        hospital: req.user.id
      });
      await inventory.save();
    }
    res.json({ success: true, inventory });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error loading stock inventory' });
  }
});

// @route   PUT /api/inventory/update
// @desc    Update stock inventory values (Authorized Hospital / BloodBank staff only)
// @access  Private (Hospital / BloodBank / Admin)
router.put('/update', protect, authorize('Hospital', 'BloodBank', 'Admin'), async (req, res) => {
  const stockUpdate = req.body; // Expect JSON object with blood group counts

  try {
    let inventory = await Inventory.findOne({ hospital: req.user.id });
    if (!inventory) {
      inventory = await Inventory.findOne();
    }
    if (!inventory) {
      inventory = new Inventory({ hospital: req.user.id });
    }

    const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    for (const type of bloodTypes) {
      if (stockUpdate[type] !== undefined) {
        // Parse and ensure positive number
        const count = parseInt(stockUpdate[type]);
        inventory[type] = isNaN(count) ? 0 : Math.max(0, count);
      }
    }

    inventory.lastUpdated = new Date();
    await inventory.save();

    res.json({ success: true, message: 'Inventory updated successfully', inventory });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error updating stock inventory' });
  }
});

// @route   GET /api/inventory/all
// @desc    Get inventory counts for all hospitals (to show on map/listings)
// @access  Private
router.get('/all', protect, async (req, res) => {
  try {
    // Find all hospitals and query their inventories
    const inventories = await Inventory.find()
      .populate('hospital', 'name phone address location')
      .sort({ lastUpdated: -1 });

    res.json({ success: true, inventories });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error loading blood directories' });
  }
});

module.exports = router;
