import { Controller, Get, SetMetadata } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';

export const IS_PUBLIC_KEY = 'isPublic';
const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService, private redis: RedisService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Check system health' })
  async check() {
    const checks: Record<string, any> = {};

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      checks.database = { status: 'ok' };
    } catch (err) {
      checks.database = { status: 'error', message: (err as Error).message };
    }

    try {
      await this.redis.set('health:ping', '1', 5);
      checks.redis = { status: 'ok' };
    } catch (err) {
      checks.redis = { status: 'error', message: (err as Error).message };
    }

    const allOk = Object.values(checks).every((c: any) => c.status === 'ok');
    return {
      status: allOk ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      checks,
    };
  }
}
