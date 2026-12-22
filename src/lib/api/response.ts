import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AuthGuardError } from '@/lib/auth/guard';
import type {
  ApiErrorCode,
  ApiErrorResponse,
  ApiSuccessResponse,
} from '@/types/database';

export function apiSuccess<T>(
  data: T,
  message: string,
  options?: { status?: number; meta?: Record<string, unknown> }
) {
  const body: ApiSuccessResponse<T> = {
    success: true,
    message,
    data,
    ...(options?.meta ? { meta: options.meta } : {}),
  };
  return NextResponse.json(body, { status: options?.status ?? 200 });
}

export function apiError(
  errorCode: ApiErrorCode,
  message: string,
  status: number,
  details?: Record<string, unknown>
) {
  const body: ApiErrorResponse = {
    success: false,
    error_code: errorCode,
    message,
    ...(details ? { details } : {}),
  };
  return NextResponse.json(body, { status });
}

export function handleRouteError(error: unknown) {
  if (error instanceof AuthGuardError) {
    return apiError(error.errorCode, error.message, error.status);
  }

  if (error instanceof ZodError) {
    return apiError(
      'VALIDATION_ERROR',
      'Data masukan tidak valid. Periksa kembali kolom yang diisi.',
      422,
      { issues: error.flatten().fieldErrors }
    );
  }

  console.error('[API Error]', error);
  return apiError(
    'INTERNAL_SERVER_ERROR',
    'Terjadi kesalahan internal pada server. Silakan coba beberapa saat lagi.',
    500
  );
}
