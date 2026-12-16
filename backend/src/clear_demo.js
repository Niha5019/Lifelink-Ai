const mongoose = require('mongoose');
const User = require('./models/User');
const Request = require('./models/Request');
const Inventory = require('./models/Inventory');
const Donation = require('./models/Donation');

const mongoURI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink';

async function clearDemoData() {
  try {
    await mongoose.connect(mongoURI);
    console.log('Connected to MongoDB to wipe all dummy demo data...');

    // Delete all demo users ending with @lifelink.ai
    const demoUsers = await User.find({ email: { $regex: /@lifelink\.ai$/i } });
    const demoUserIds = demoUsers.map(u => u._id);

    const deletedUsers = await User.deleteMany({ email: { $regex: /@lifelink\.ai$/i } });
    console.log(`Deleted ${deletedUsers.deletedCount} demo user records.`);

    // Delete all requests created by demo users or with demo names
    const deletedRequests = await Request.deleteMany({
      $or: [
        { requester: { $in: demoUserIds } },
        { patientName: { $in: ['Sarah Connor', 'Rohan Sharma', 'Ankita Nair', 'Person A'] } }
      ]
    });
    console.log(`Deleted ${deletedRequests.deletedCount} demo request records.`);

    // Delete all inventory records created for demo hospitals
    const deletedInventories = await Inventory.deleteMany({
      hospital: { $in: demoUserIds }
    });
    console.log(`Deleted ${deletedInventories.deletedCount} demo inventory records.`);

    // Delete all donations linked to demo users
    const deletedDonations = await Donation.deleteMany({
      $or: [
        { donor: { $in: demoUserIds } },
        { hospital: { $in: demoUserIds } }
      ]
    });
    console.log(`Deleted ${deletedDonations.deletedCount} demo donation records.`);

    console.log('✅ ALL dummy/demo data wiped clean successfully! Database is now 100% ready for real users only.');
    process.exit(0);
  } catch (err) {
    console.error('Error clearing demo data:', err);
    process.exit(1);
  }
}

clearDemoData();
