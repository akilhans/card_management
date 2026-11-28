require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');

const seed = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
      console.log('.env da ADMIN_USERNAME va ADMIN_PASSWORD ni kiriting');
      process.exit(1);
    }
    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 10);

    const existing = await User.findOne({ role: 'super_admin' });

    if (existing) {
      existing.username = ADMIN_USERNAME;
      existing.password = hashedPassword;
      await existing.save();

      console.log('✅ Super admin updated');
    } else {
      await User.create({
        username: ADMIN_USERNAME,
        password: hashedPassword,
        role: 'super_admin',
      });

      console.log('✅ Super admin created');
    }

  

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ Error:', err);
    process.exit(1);
  }
};

seed();