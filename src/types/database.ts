export type UserRole = 'OWNER' | 'APPRAISER' | 'ADMIN_OPS' | 'SALES';

export const USER_ROLES: readonly UserRole[] = [
  'OWNER',
  'APPRAISER',
  'ADMIN_OPS',
  'SALES',
] as const;

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN_FIELD_ACCESS'
  | 'RESOURCE_NOT_FOUND'
  | 'VEHICLE_ALREADY_LOCKED'
  | 'MARGIN_BELOW_GUARDRAIL'
  | 'TRADE_IN_OVERALLOWANCE'
  | 'COST_OVERRUN_ACK_REQUIRED'
  | 'VALIDATION_ERROR'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'INTERNAL_SERVER_ERROR';

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  error_code: ApiErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type VehicleStatus =
  | 'DRAFT'
  | 'RECONDITIONING'
  | 'READY'
  | 'BOOKED'
  | 'SOLD'
  | 'CANCELLED';

export type FinancingSchemeType = 'CONVENTIONAL' | 'SYARIAH';

export type NegotiationStatus =
  | 'AUTO_APPROVED'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED';

export type TransactionStatus = 'BOOKED' | 'SOLD' | 'CANCELLED';

export type AlertType =
  | 'COST_OVERRUN'
  | 'AGING_WARNING'
  | 'AGING_CRITICAL'
  | 'AGING_LIQUIDATION';

export type MarketFeasibilityStatus = 'GREEN' | 'YELLOW' | 'RED';

export interface AuthenticatedUser {
  id: string;
  authUserId: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
}
