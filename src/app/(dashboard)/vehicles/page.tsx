import type { Metadata } from 'next';
import { VehicleInventory } from '@/components/vehicles/VehicleInventory';

export const metadata: Metadata = {
  title: 'Inventori Unit — AutoPrice Pro',
  description: 'Daftar inventori kendaraan showroom mobil bekas dengan indikator usia stok dan harga aktif.',
};

export default function VehiclesPage() {
  return <VehicleInventory />;
}
