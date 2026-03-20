import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  const adminPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@123456', 12);

  const admin = await prisma.user.upsert({
    where: { email: process.env.ADMIN_EMAIL || 'admin@ewallet.com' },
    update: {},
    create: {
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL || 'admin@ewallet.com',
      phone: '+20100000000',
      password: adminPassword,
      role: UserRole.ADMIN,
      emailVerified: true,
      wallet: { create: { balance: 0, currency: 'USD' } },
    },
  });

  console.log(`✅ Admin created: ${admin.email}`);
  console.log('✅ Seed complete!');
}

main().catch(console.error).finally(() => prisma.$disconnect());
