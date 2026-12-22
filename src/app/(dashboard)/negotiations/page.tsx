import type { Metadata } from 'next';
import { NegotiationsBoard } from '@/components/negotiations/NegotiationsBoard';

export const metadata: Metadata = {
  title: 'Negosiasi — AutoPrice Pro',
};

export default function NegotiationsPage() {
  return <NegotiationsBoard />;
}
