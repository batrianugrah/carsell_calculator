import type { Metadata } from 'next';
import { VehicleDetail } from '@/components/vehicles/VehicleDetail';

export const metadata: Metadata = {
  title: 'Detail Unit — AutoPrice Pro',
  description: 'Ringkasan harga 4 lapis, simulator kredit Cash/Konvensional/Syariah, dan marketing QR unit.',
};

export default async function VehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VehicleDetail vehicleId={id} />;
}
