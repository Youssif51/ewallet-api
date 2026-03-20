import {
  ExceptionFilter, Catch, ArgumentsHost, HttpException,
  HttpStatus, Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'object') {
        const r = exceptionResponse as any;
        message = Array.isArray(r.message) ? r.message.join(', ') : r.message || message;
        code = r.error || exception.name || code;
      } else {
        message = exceptionResponse as string;
      }
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    const errorCode = code.toUpperCase().replace(/\s/g, '_');
    
    if (status >= 500) {
      this.logger.error(`${request.method} ${request.url} - ${status}: ${message}`, 
        exception instanceof Error ? exception.stack : '');
    }

    response.status(status).json({
      success: false,
      error: {
        code: errorCode,
        message,
        ...(process.env.NODE_ENV !== 'production' && exception instanceof Error
          ? { stack: exception.stack }
          : {}),
      },
      meta: {
        timestamp: new Date().toISOString(),
        path: request.url,
        requestId: (request as any).requestId,
      },
    });
  }
}
