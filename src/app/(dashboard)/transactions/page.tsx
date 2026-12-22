import type { Metadata } from 'next';
import { TransactionsBoard } from '@/components/transactions/TransactionsBoard';

export const metadata: Metadata = {
  title: 'Transaksi — AutoPrice Pro',
};

export default function TransactionsPage() {
  return <TransactionsBoard />;
}
