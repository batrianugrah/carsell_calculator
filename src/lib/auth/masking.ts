import 'server-only';
import type { UserRole } from '@/types/database';

/**
 * Daftar field rahasia yang DILARANG keras muncul pada respons untuk role SALES.
 * Digunakan untuk audit defensif sebelum mengembalikan DTO ke client.
 */
export const SALES_FORBIDDEN_FIELDS = [
  'hpp',
  'total_hpp',
  'live_total_hpp',
  'snapshot_total_hpp',
  'acquisition_cost',
  'holding_cost',
  'accrued_holding_cost',
  'daily_holding_rate',
  'reconditioning_cost',
  'actual_recond_cost',
  'estimated_recond_cost',
  'tax_doc_cost',
  'actual_tax_doc_cost',
  'estimated_tax_doc_cost',
  'broker_commission_cost',
  'actual_broker_fee',
  'estimated_broker_fee',
  'dealer_refund_fixed',
  'dealer_refund_pct',
  'dealer_refund_gross',
  'projected_net_profit',
  'effective_net_profit',
  'profit_without_refund',
  'profit_without_refund_pct',
  'owner_profit_summary',
  'hard_floor_price',
  'clearance_price',
] as const;

export function isSalesRole(role: UserRole): boolean {
  return role === 'SALES';
}

export interface RawPricingSnapshot {
  id: string;
  vehicle_id: string;
  acquisition_cost: string;
  reconditioning_cost: string;
  tax_doc_cost: string;
  broker_commission_cost: string;
  holding_cost: string;
  stock_age_days: number;
  total_hpp: string;
  is_pkp: boolean;
  ppn_rate: string;
  target_margin_pct: string;
  negotiation_buffer_pct: string;
  hard_floor_price: string;
  target_net_price: string;
  listing_price: string;
  clearance_price: string;
  min_autonomous_nego_price: string;
  is_current: boolean;
  override_reason: string | null;
  created_at: string;
}

/**
 * DTO Harga 4 Lapis dengan RBAC field masking ketat:
 * - SALES hanya boleh menerima listing_price & min_autonomous_nego_price.
 * - OWNER, APPRAISER, ADMIN_OPS menerima snapshot lengkap.
 */
export function maskPricingSnapshotForRole(
  snapshot: RawPricingSnapshot,
  role: UserRole
) {
  if (isSalesRole(role)) {
    return {
      vehicle_id: snapshot.vehicle_id,
      listing_price: String(snapshot.listing_price),
      min_autonomous_nego_price: String(snapshot.min_autonomous_nego_price),
      updated_at: snapshot.created_at,
    };
  }

  return {
    id: snapshot.id,
    vehicle_id: snapshot.vehicle_id,
    acquisition_cost: String(snapshot.acquisition_cost),
    reconditioning_cost: String(snapshot.reconditioning_cost),
    tax_doc_cost: String(snapshot.tax_doc_cost),
    broker_commission_cost: String(snapshot.broker_commission_cost),
    holding_cost: String(snapshot.holding_cost),
    stock_age_days: snapshot.stock_age_days,
    total_hpp: String(snapshot.total_hpp),
    is_pkp: snapshot.is_pkp,
    ppn_rate: String(snapshot.ppn_rate),
    target_margin_pct: String(snapshot.target_margin_pct),
    negotiation_buffer_pct: String(snapshot.negotiation_buffer_pct),
    hard_floor_price: String(snapshot.hard_floor_price),
    target_net_price: String(snapshot.target_net_price),
    listing_price: String(snapshot.listing_price),
    clearance_price: String(snapshot.clearance_price),
    min_autonomous_nego_price: String(snapshot.min_autonomous_nego_price),
    is_current: snapshot.is_current,
    override_reason: snapshot.override_reason,
    created_at: snapshot.created_at,
  };
}
