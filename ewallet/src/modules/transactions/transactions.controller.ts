import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { TransactionsService } from './transactions.service';
import { ListTransactionsDto } from './dto/list-transactions.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Transactions')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('wallet/transactions')
export class TransactionsController {
  constructor(private transactionsService: TransactionsService) {}

  @Get()
  @ApiOperation({ summary: 'List transactions with filters and pagination' })
  listTransactions(@CurrentUser('id') userId: string, @Query() dto: ListTransactionsDto) {
    return this.transactionsService.listTransactions(userId, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single transaction detail' })
  getTransaction(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.transactionsService.getTransaction(userId, id);
  }
}
