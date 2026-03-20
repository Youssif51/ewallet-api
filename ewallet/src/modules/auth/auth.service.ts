import {
  Injectable, ConflictException, UnauthorizedException,
  BadRequestException, ForbiddenException, Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import * as bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UserStatus } from '@prisma/client';

const LOGIN_ATTEMPTS_PREFIX = 'login_attempts:';
const LOGIN_LOCK_PREFIX = 'login_lock:';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_SECONDS = 900; // 15 min

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name); // Logger for logging messages

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private redis: RedisService,
  ) {}

  async register(dto: RegisterDto) {
    const existingEmail = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existingEmail) throw new ConflictException('Email already registered');

    const existingPhone = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
    if (existingPhone) throw new ConflictException('Phone number already registered');

    const hashedPassword = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: { name: dto.name, email: dto.email, phone: dto.phone, password: hashedPassword },
      });
      await tx.wallet.create({ data: { userId: newUser.id } });
      return newUser;
    });

    this.logger.log(`New user registered: ${user.email}`);
    const tokens = await this.generateTokenPair(user.id, user.email, user.role); // console.log(...tokens) => accessToken, refreshToken => { accessToken, refreshToken }

    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      ...tokens, // return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, accessToken, refreshToken }
    };
  }

  async login(dto: LoginDto) {
    const lockKey = `${LOGIN_LOCK_PREFIX}${dto.email}`;
    const isLocked = await this.redis.exists(lockKey);
    if (isLocked) {
      throw new ForbiddenException('Account temporarily locked. Try again in 15 minutes.');
    }

    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await this.incrementLoginAttempts(dto.email);
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status === UserStatus.SUSPENDED) throw new ForbiddenException('Account suspended');
    if (user.status === UserStatus.FROZEN) throw new ForbiddenException('Account frozen. Contact support.');

    const passwordValid = await bcrypt.compare(dto.password, user.password);
    if (!passwordValid) {
      await this.incrementLoginAttempts(dto.email);
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.redis.del(`${LOGIN_ATTEMPTS_PREFIX}${dto.email}`);
    this.logger.log(`User logged in: ${user.email}`);

    const tokens = await this.generateTokenPair(user.id, user.email, user.role);
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(refreshToken, {
        secret: this.config.get('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { user: true },
    });

    if (!storedToken || storedToken.isRevoked || new Date() > storedToken.expiresAt) {
      // Token reuse — revoke entire family
      if (storedToken) {
        await this.revokeTokenFamily(storedToken.family);
        await this.prisma.user.update({
          where: { id: storedToken.userId },
          data: { status: UserStatus.SUSPENDED },
        });
        this.logger.warn(`Token reuse detected for user ${storedToken.userId} — account suspended`);
      }
      throw new UnauthorizedException('Refresh token compromised');
    }

    await this.prisma.refreshToken.update({ where: { id: storedToken.id }, data: { isRevoked: true } });

    const tokens = await this.generateTokenPair(storedToken.userId, storedToken.user.email, storedToken.user.role, storedToken.family);
    return tokens;
  }

  async logout(userId: string, refreshToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, token: refreshToken },
      data: { isRevoked: true },
    });
    this.logger.log(`User logged out: ${userId}`);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const valid = await bcrypt.compare(dto.currentPassword, user.password);
    if (!valid) throw new BadRequestException('Current password is incorrect');

    const hashed = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { password: hashed } });
    await this.prisma.refreshToken.updateMany({ where: { userId }, data: { isRevoked: true } });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, emailVerified: true, createdAt: true },
    });
    return user;
  }

  private async generateTokenPair(userId: string, email: string, role: string, family?: string) {
    const tokenFamily = family || uuidv4();
    const payload = { sub: userId, email, role };

    const accessToken = this.jwtService.sign(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET'),
      expiresIn: this.config.get('JWT_ACCESS_EXPIRES_IN', '15m'),
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: this.config.get('JWT_REFRESH_SECRET'),
      expiresIn: this.config.get('JWT_REFRESH_EXPIRES_IN', '7d'),
    });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await this.prisma.refreshToken.create({
      data: { userId, token: refreshToken, family: tokenFamily, expiresAt },
    });

    return { accessToken, refreshToken };
  }

  private async incrementLoginAttempts(email: string) {
    const key = `${LOGIN_ATTEMPTS_PREFIX}${email}`;
    const attempts = await this.redis.incr(key);
    if (attempts === 1) await this.redis.expire(key, 900);
    if (attempts >= MAX_LOGIN_ATTEMPTS) {
      await this.redis.set(`${LOGIN_LOCK_PREFIX}${email}`, '1', LOCK_DURATION_SECONDS);
      await this.redis.del(key);
    }
  }

  private async revokeTokenFamily(family: string) {
    await this.prisma.refreshToken.updateMany({ where: { family }, data: { isRevoked: true } });
  }
}
