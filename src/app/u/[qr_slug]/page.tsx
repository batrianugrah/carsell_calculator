import type { Metadata } from 'next';
import { PublicUnitView } from '@/components/public/PublicUnitView';

export const metadata: Metadata = {
  title: 'Informasi Unit — AutoPrice Pro',
  description: 'Informasi spesifikasi, status inspeksi, harga tayang, dan simulasi cicilan unit showroom.',
};

export default async function PublicUnitPage({
  params,
}: {
  params: Promise<{ qr_slug: string }>;
}) {
  const { qr_slug: qrSlug } = await params;
  return <PublicUnitView qrSlug={qrSlug} />;
}
