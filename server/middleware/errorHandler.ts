import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodType } from 'zod';
import { logger } from '../services/logger.ts';

export class HttpError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation Error',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.statusCode === 403 ? 'Forbidden' : 'Request Error',
      message: err.message,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation Error',
      issues: err.issues,
    });
    return;
  }

  const bodyErr = err as { status?: number; type?: string } | null;
  if (err instanceof SyntaxError && bodyErr?.status === 400) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Malformed JSON request body.',
    });
    return;
  }

  if (bodyErr?.status === 413 || bodyErr?.type === 'entity.too.large') {
    res.status(413).json({
      error: 'Payload Too Large',
      message: 'Request body exceeds maximum allowed size.',
    });
    return;
  }

  logger.error('Unhandled API error', {
    method: req.method,
    path: req.path,
    err,
  });

  res.status(500).json({
    error: 'Internal Server Error',
    message: 'An unexpected error occurred.',
  });
}
