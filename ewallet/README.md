# 💰 E-Wallet API

> **Electronic Wallet & Micro-Payment Gateway** — Production-grade NestJS backend  
> Built by Youssef | Portfolio Project

[![NestJS](https://img.shields.io/badge/NestJS-10-red)](https://nestjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)](https://typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-blue)](https://postgresql.org)
[![Redis](https://img.shields.io/badge/Redis-7-red)](https://redis.io)

---

## 🚀 Quick Start

### Prerequisites
- Node.js 20+
- Docker & Docker Compose

### 1. Clone & Install
```bash
git clone <repo-url>
cd ewallet-api
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your values
```

### 3. Start Infrastructure
```bash
docker-compose up postgres redis -d
```

### 4. Run Migrations & Seed
```bash
npx prisma migrate dev
npm run prisma:seed
```

### 5. Start API
```bash
npm run start:dev
```

**API:** http://localhost:3000/api/v1  
**Swagger:** http://localhost:3000/api/docs  
**PgAdmin:** http://localhost:5050

---

## 🏗️ Architecture

```
src/
├── modules/
│   ├── auth/          # JWT auth, registration, token rotation
│   ├── wallet/        # Deposit, withdraw, P2P transfer (ACID)
│   ├── transactions/  # History with filtering & pagination
│   ├── notifications/ # Email + in-app + WebSocket push
│   ├── reports/       # PDF & Excel statement generation
│   ├── admin/         # User management & platform stats
│   └── health/        # DB + Redis health checks
├── common/
│   ├── guards/        # JwtAuthGuard, RolesGuard
│   ├── decorators/    # @CurrentUser, @Roles
│   ├── filters/       # AllExceptionsFilter
│   ├── interceptors/  # ResponseInterceptor
│   ├── redis/         # RedisModule & RedisService
│   └── email/         # SendGrid email service
└── prisma/            # PrismaService & PrismaModule
```

## 🔐 Key Technical Features

| Feature | Implementation |
|---------|---------------|
| ACID Transactions | `prisma.$transaction()` with `SELECT FOR UPDATE` |
| Deadlock Prevention | Wallets locked in consistent ID order |
| Idempotency | Redis-stored keys per request (24h TTL) |
| Token Security | JWT rotation + family revocation on reuse |
| Rate Limiting | 100 req/min global, 10 req/min on auth |
| Balance Caching | Redis 30s TTL, invalidated on writes |
| Real-time Push | Socket.io WebSocket gateway |

## 📊 API Endpoints

| Module | Endpoints |
|--------|-----------|
| Auth | POST /auth/register, /auth/login, /auth/refresh, /auth/logout, GET /auth/me |
| Wallet | GET /wallet, POST /wallet/deposit, /wallet/withdraw, /wallet/transfer |
| Transactions | GET /wallet/transactions, /wallet/transactions/:id |
| Notifications | GET /notifications, PATCH /notifications/:id/read |
| Reports | GET /reports/statement/pdf, /reports/statement/excel |
| Admin | GET /admin/users, /admin/stats, PATCH /admin/users/:id/freeze |

## 🧪 Testing

```bash
npm test              # Unit tests
npm run test:cov      # With coverage report
npm run test:e2e      # End-to-end tests
```

## 🐳 Docker

```bash
docker-compose up     # Full stack
docker-compose up --build api  # Rebuild API only
```

## 📦 Environment Variables

See `.env.example` for all required variables.

---

*Built with purpose by Youssef 🚀*
