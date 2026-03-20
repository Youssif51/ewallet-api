import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as sgMail from '@sendgrid/mail';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly fromEmail: string;
  private readonly fromName: string;

  constructor(private config: ConfigService) {
    const apiKey = config.get<string>('SENDGRID_API_KEY');
    if (apiKey) sgMail.setApiKey(apiKey);
    this.fromEmail = config.get('SENDGRID_FROM_EMAIL', 'noreply@ewallet.com');
    this.fromName = config.get('SENDGRID_FROM_NAME', 'E-Wallet');
  }

  async sendTransactionEmail(to: string, subject: string, html: string): Promise<void> {
    try {
      await sgMail.send({
        to,
        from: { email: this.fromEmail, name: this.fromName },
        subject,
        html,
      });
      this.logger.log(`Email sent to ${to}: ${subject}`);
    } catch (err) {
      this.logger.error(`Failed to send email to ${to}`, err);
      // Retry logic would be implemented with BullMQ in production
    }
  }

  async sendWelcomeEmail(to: string, name: string): Promise<void> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #1a1a2e;">Welcome to E-Wallet, ${name}! 🎉</h2>
        <p>Your account has been created successfully. Your wallet is ready to use.</p>
        <p>Start by making your first deposit!</p>
        <hr style="border-color: #e0e0e0;" />
        <small style="color: #999;">E-Wallet — Secure Digital Payments</small>
      </div>
    `;
    await this.sendTransactionEmail(to, 'Welcome to E-Wallet!', html);
  }

  async sendDepositEmail(to: string, name: string, amount: number, balance: number, refId: string): Promise<void> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2e7d32;">Deposit Successful ✅</h2>
        <p>Hi ${name},</p>
        <p>We've received your deposit of <strong>$${amount.toFixed(2)}</strong>.</p>
        <table style="width:100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 8px; color: #666;">Amount</td><td style="padding: 8px; font-weight: bold; color: #2e7d32;">+$${amount.toFixed(2)}</td></tr>
          <tr><td style="padding: 8px; color: #666;">New Balance</td><td style="padding: 8px; font-weight: bold;">$${balance.toFixed(2)}</td></tr>
          <tr><td style="padding: 8px; color: #666;">Reference</td><td style="padding: 8px; font-size: 12px; color: #999;">${refId}</td></tr>
          <tr><td style="padding: 8px; color: #666;">Time</td><td style="padding: 8px;">${new Date().toUTCString()}</td></tr>
        </table>
        <hr style="border-color: #e0e0e0;" />
        <small style="color: #999;">If you did not initiate this transaction, contact support immediately.</small>
      </div>
    `;
    await this.sendTransactionEmail(to, 'Deposit Confirmed — E-Wallet', html);
  }

  async sendWithdrawalEmail(to: string, name: string, amount: number, balance: number, refId: string): Promise<void> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #c62828;">Withdrawal Processed 💸</h2>
        <p>Hi ${name}, your withdrawal has been processed.</p>
        <table style="width:100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 8px; color: #666;">Amount</td><td style="padding: 8px; font-weight: bold; color: #c62828;">-$${amount.toFixed(2)}</td></tr>
          <tr><td style="padding: 8px; color: #666;">Remaining Balance</td><td style="padding: 8px; font-weight: bold;">$${balance.toFixed(2)}</td></tr>
          <tr><td style="padding: 8px; color: #666;">Reference</td><td style="padding: 8px; font-size: 12px; color: #999;">${refId}</td></tr>
          <tr><td style="padding: 8px; color: #666;">Time</td><td style="padding: 8px;">${new Date().toUTCString()}</td></tr>
        </table>
      </div>
    `;
    await this.sendTransactionEmail(to, 'Withdrawal Processed — E-Wallet', html);
  }
}
