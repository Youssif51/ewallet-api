import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as PDFDocument from 'pdfkit';
import * as ExcelJS from 'exceljs';
import { Response } from 'express';
import { TransactionType } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(private prisma: PrismaService) {}

  private async getStatementData(userId: string, dateFrom?: string, dateTo?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { wallet: true },
    });

    const where: any = {
      OR: [{ senderWalletId: user.wallet!.id }, { recipientWalletId: user.wallet!.id }],
      status: 'COMPLETED',
    };
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) where.createdAt.lte = new Date(dateTo);
    }

    const transactions = await this.prisma.transaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    return { user, transactions };
  }

  async generatePdf(userId: string, res: Response, dateFrom?: string, dateTo?: string) {
    const { user, transactions } = await this.getStatementData(userId, dateFrom, dateTo);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="statement-${Date.now()}.pdf"`);

    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    doc.pipe(res);

    // Header
    doc.fontSize(24).fillColor('#1a1a2e').text('E-Wallet', 50, 50);
    doc.fontSize(10).fillColor('#666').text('Account Statement', 50, 80);
    doc.moveTo(50, 100).lineTo(545, 100).stroke('#e0e0e0');

    // User Info
    doc.fontSize(12).fillColor('#333').text(`Account Holder: ${user.name}`, 50, 115);
    doc.text(`Email: ${user.email}`, 50, 132);
    doc.text(`Currency: ${user.wallet?.currency || 'USD'}`, 50, 149);
    doc.text(`Statement Date: ${new Date().toLocaleDateString()}`, 300, 115);
    if (dateFrom) doc.text(`From: ${new Date(dateFrom).toLocaleDateString()}`, 300, 132);
    if (dateTo) doc.text(`To: ${new Date(dateTo).toLocaleDateString()}`, 300, 149);

    doc.moveTo(50, 175).lineTo(545, 175).stroke('#e0e0e0');

    // Summary
    const totalCredits = transactions
      .filter(t => t.type === TransactionType.DEPOSIT || t.type === TransactionType.TRANSFER_RECEIVE)
      .reduce((sum, t) => sum + Number(t.amount), 0);
    const totalDebits = transactions
      .filter(t => t.type === TransactionType.WITHDRAWAL || t.type === TransactionType.TRANSFER_SEND)
      .reduce((sum, t) => sum + Number(t.amount), 0);

    doc.fontSize(11).fillColor('#2e7d32').text(`Total Credits: $${totalCredits.toFixed(2)}`, 50, 190);
    doc.fillColor('#c62828').text(`Total Debits: $${totalDebits.toFixed(2)}`, 200, 190);
    doc.fillColor('#333').text(`Transactions: ${transactions.length}`, 380, 190);

    // Table Header
    let y = 225;
    doc.rect(50, y, 495, 22).fill('#1a1a2e');
    doc.fontSize(9).fillColor('#fff');
    doc.text('Date', 55, y + 6);
    doc.text('Type', 145, y + 6);
    doc.text('Amount', 240, y + 6);
    doc.text('Status', 330, y + 6);
    doc.text('Reference', 400, y + 6);

    y += 22;
    transactions.forEach((txn, i) => {
      if (y > 760) { doc.addPage(); y = 50; }
      const isCredit = txn.type === TransactionType.DEPOSIT || txn.type === TransactionType.TRANSFER_RECEIVE;
      doc.rect(50, y, 495, 20).fill(i % 2 === 0 ? '#f9f9f9' : '#fff');
      doc.fontSize(8).fillColor('#333');
      doc.text(new Date(txn.createdAt).toLocaleDateString(), 55, y + 5);
      doc.text(txn.type.replace(/_/g, ' '), 145, y + 5);
      doc.fillColor(isCredit ? '#2e7d32' : '#c62828');
      doc.text(`${isCredit ? '+' : '-'}$${Number(txn.amount).toFixed(2)}`, 240, y + 5);
      doc.fillColor('#333');
      doc.text(txn.status, 330, y + 5);
      doc.fontSize(7).text(txn.referenceId.slice(0, 16) + '...', 400, y + 6);
      y += 20;
    });

    doc.end();
    this.logger.log(`PDF statement generated for user ${userId}`);
  }

  async generateExcel(userId: string, res: Response, dateFrom?: string, dateTo?: string) {
    const { user, transactions } = await this.getStatementData(userId, dateFrom, dateTo);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="statement-${Date.now()}.xlsx"`);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'E-Wallet API';
    workbook.created = new Date();

    const headerStyle: Partial<ExcelJS.Style> = {
      font: { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A1A2E' } },
      alignment: { horizontal: 'center' },
      border: { bottom: { style: 'thin' } },
    };

    const addSheet = (name: string, data: typeof transactions) => {
      const sheet = workbook.addWorksheet(name);
      sheet.columns = [
        { header: 'Date', key: 'date', width: 18 },
        { header: 'Type', key: 'type', width: 20 },
        { header: 'Amount', key: 'amount', width: 14 },
        { header: 'Currency', key: 'currency', width: 10 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Balance After', key: 'balance', width: 16 },
        { header: 'Note', key: 'note', width: 28 },
        { header: 'Reference ID', key: 'ref', width: 38 },
      ];
      sheet.getRow(1).eachCell(cell => Object.assign(cell, headerStyle));

      data.forEach(txn => {
        const isCredit = txn.type === TransactionType.DEPOSIT || txn.type === TransactionType.TRANSFER_RECEIVE;
        const row = sheet.addRow({
          date: new Date(txn.createdAt).toLocaleString(),
          type: txn.type.replace(/_/g, ' '),
          amount: Number(txn.amount),
          currency: txn.currency,
          status: txn.status,
          balance: Number(txn.walletBalanceAfter),
          note: txn.note || '',
          ref: txn.referenceId,
        });
        row.getCell('amount').fill = {
          type: 'pattern', pattern: 'solid',
          fgColor: { argb: isCredit ? 'FFE8F5E9' : 'FFFFEBEE' },
        };
        row.getCell('amount').font = { color: { argb: isCredit ? 'FF2E7D32' : 'FFC62828' }, bold: true };
      });
      return sheet;
    };

    addSheet('All Transactions', transactions);
    addSheet('Deposits', transactions.filter(t => t.type === TransactionType.DEPOSIT || t.type === TransactionType.TRANSFER_RECEIVE));
    addSheet('Withdrawals', transactions.filter(t => t.type === TransactionType.WITHDRAWAL || t.type === TransactionType.TRANSFER_SEND));

    await workbook.xlsx.write(res);
    this.logger.log(`Excel statement generated for user ${userId}`);
  }
}
