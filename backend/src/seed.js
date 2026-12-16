const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Inventory = require('./models/Inventory');
const Request = require('./models/Request');
const Donation = require('./models/Donation');
const Reward = require('./models/Reward');

async function seedDatabase() {
  try {
    const demoUser = await User.findOne({ email: 'karan@lifelink.ai' });
    if (demoUser) {
      console.log('🌱 Database already contains demo data. Skipping initial seeding.');
      return;
    }

    console.log('🌱 Seeding database with initial production-ready records...');

    const salt = await bcrypt.genSalt(10);
    const defaultPassword = await bcrypt.hash('password123', salt);

    // 1. Seed Hospitals & Blood Banks
    const hospital1 = new User({
      name: 'Apollo Hospital',
      email: 'apollo@lifelink.ai',
      password: defaultPassword,
      role: 'Hospital',
      bloodGroup: '',
      phone: '+91 40 2360 7777',
      address: 'Jubilee Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4150, 17.4460] },
      isAvailable: true
    });

    const hospital2 = new User({
      name: 'NIMS Hospital',
      email: 'nims@lifelink.ai',
      password: defaultPassword,
      role: 'Hospital',
      bloodGroup: '',
      phone: '+91 40 2348 0101',
      address: 'Punjagutta, Hyderabad',
      location: { type: 'Point', coordinates: [78.4483, 17.4239] },
      isAvailable: true
    });

    const hospital3 = new User({
      name: 'Yashoda Hospital',
      email: 'yashoda@lifelink.ai',
      password: defaultPassword,
      role: 'Hospital',
      bloodGroup: '',
      phone: '+91 40 4567 8900',
      address: 'Somajiguda, Hyderabad',
      location: { type: 'Point', coordinates: [78.4617, 17.4325] },
      isAvailable: true
    });

    const bank1 = new User({
      name: 'Red Cross Central Blood Bank',
      email: 'redcross@lifelink.ai',
      password: defaultPassword,
      role: 'BloodBank',
      bloodGroup: '',
      phone: '+91 40 2331 4321',
      address: 'Banjara Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4483, 17.4139] },
      isAvailable: true
    });

    const bank2 = new User({
      name: 'NTR Trust Blood Bank',
      email: 'ntrtrust@lifelink.ai',
      password: defaultPassword,
      role: 'BloodBank',
      bloodGroup: '',
      phone: '+91 40 3041 5555',
      address: 'Banjara Hills Road No 1, Hyderabad',
      location: { type: 'Point', coordinates: [78.4517, 17.4189] },
      isAvailable: true
    });

    await Promise.all([hospital1.save(), hospital2.save(), hospital3.save(), bank1.save(), bank2.save()]);

    // 2. Seed Inventories for Hospitals & Blood Banks
    const inventories = [
      new Inventory({ hospital: hospital1._id, 'A+': 18, 'A-': 4, 'B+': 12, 'B-': 3, 'AB+': 6, 'AB-': 2, 'O+': 25, 'O-': 5 }),
      new Inventory({ hospital: hospital2._id, 'A+': 10, 'A-': 2, 'B+': 15, 'B-': 1, 'AB+': 4, 'AB-': 1, 'O+': 20, 'O-': 2 }),
      new Inventory({ hospital: hospital3._id, 'A+': 8, 'A-': 1, 'B+': 9, 'B-': 2, 'AB+': 3, 'AB-': 0, 'O+': 14, 'O-': 3 }),
      new Inventory({ hospital: bank1._id, 'A+': 30, 'A-': 8, 'B+': 24, 'B-': 6, 'AB+': 10, 'AB-': 4, 'O+': 40, 'O-': 10 }),
      new Inventory({ hospital: bank2._id, 'A+': 22, 'A-': 5, 'B+': 19, 'B-': 4, 'AB+': 8, 'AB-': 3, 'O+': 35, 'O-': 7 })
    ];
    await Promise.all(inventories.map(inv => inv.save()));

    // 3. Seed Donors & Users
    const donor1 = new User({
      name: 'Karan Sharma',
      email: 'karan@lifelink.ai',
      password: defaultPassword,
      role: 'Donor',
      gender: 'Male',
      bloodGroup: 'O+',
      phone: '+91 99001 12233',
      address: 'Jubilee Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4010, 17.4350] },
      isAvailable: true,
      isVerifiedDonor: true,
      verificationStatus: 'Verified',
      medicalApproval: true,
      rewardsPoints: 450,
      completedDonations: 4,
      badges: ['First Savior', 'Bronze Life Saver', 'Verified Guardian'],
      weight: 72,
      age: 28
    });

    const donor2 = new User({
      name: 'Sunil Rao',
      email: 'sunil@lifelink.ai',
      password: defaultPassword,
      role: 'Donor',
      gender: 'Male',
      bloodGroup: 'B+',
      phone: '+91 99887 76655',
      address: 'Madhapur, Hyderabad',
      location: { type: 'Point', coordinates: [78.3910, 17.4480] },
      isAvailable: true,
      isVerifiedDonor: true,
      verificationStatus: 'Verified',
      medicalApproval: true,
      rewardsPoints: 300,
      completedDonations: 3,
      badges: ['First Savior', 'Bronze Life Saver', 'Verified Guardian'],
      weight: 68,
      age: 31
    });

    const donor3 = new User({
      name: 'Priya Nair',
      email: 'priya@lifelink.ai',
      password: defaultPassword,
      role: 'Donor',
      gender: 'Female',
      bloodGroup: 'O-',
      phone: '+91 88776 65544',
      address: 'Banjara Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4350, 17.4190] },
      isAvailable: true,
      isVerifiedDonor: true,
      verificationStatus: 'Verified',
      medicalApproval: true,
      rewardsPoints: 600,
      completedDonations: 6,
      badges: ['First Savior', 'Bronze Life Saver', 'Silver Life Saver', 'Hero Donor', 'Verified Guardian'],
      weight: 58,
      age: 26
    });

    const donor4 = new User({
      name: 'David Lee',
      email: 'david@lifelink.ai',
      password: defaultPassword,
      role: 'Donor',
      gender: 'Male',
      bloodGroup: 'A-',
      phone: '+91 77665 54433',
      address: 'Gachibowli, Hyderabad',
      location: { type: 'Point', coordinates: [78.3610, 17.4400] },
      isAvailable: true,
      isVerifiedDonor: false,
      verificationStatus: 'Pending',
      medicalApproval: true,
      rewardsPoints: 200,
      completedDonations: 2,
      badges: ['First Savior'],
      weight: 75,
      age: 29
    });

    const requester1 = new User({
      name: 'Sarah Connor',
      email: 'sarah@lifelink.ai',
      password: defaultPassword,
      role: 'User',
      bloodGroup: 'O-',
      phone: '+91 98765 11111',
      address: 'Hitec City, Hyderabad',
      location: { type: 'Point', coordinates: [78.3810, 17.4500] },
      isAvailable: false
    });

    await Promise.all([donor1.save(), donor2.save(), donor3.save(), donor4.save(), requester1.save()]);

    // 4. Seed Requests
    const req1 = new Request({
      patientName: 'Sarah Connor',
      requester: requester1._id,
      bloodGroup: 'O-',
      unitsRequired: 3,
      hospitalName: 'Apollo Hospital, Jubilee Hills',
      hospitalLocation: { type: 'Point', coordinates: [78.4150, 17.4460] },
      contactPhone: '+91 98765 11111',
      urgency: 'Critical',
      status: 'Pending'
    });

    const req2 = new Request({
      patientName: 'Rohan Sharma',
      requester: requester1._id,
      bloodGroup: 'B+',
      unitsRequired: 2,
      hospitalName: 'NIMS Hospital, Punjagutta',
      hospitalLocation: { type: 'Point', coordinates: [78.4483, 17.4239] },
      contactPhone: '+91 98765 22222',
      urgency: 'High',
      status: 'Pending'
    });

    const req3 = new Request({
      patientName: 'Ankita Nair',
      requester: requester1._id,
      bloodGroup: 'AB-',
      unitsRequired: 1,
      hospitalName: 'Yashoda Hospital, Somajiguda',
      hospitalLocation: { type: 'Point', coordinates: [78.4617, 17.4325] },
      contactPhone: '+91 98765 33333',
      urgency: 'Normal',
      status: 'Accepted',
      acceptedDonors: [{ donor: donor3._id, status: 'Accepted' }]
    });

    await Promise.all([req1.save(), req2.save(), req3.save()]);

    console.log('✅ Database seeded successfully with live records.');
  } catch (error) {
    console.error('❌ Database seeding error:', error);
  }
}

module.exports = seedDatabase;
