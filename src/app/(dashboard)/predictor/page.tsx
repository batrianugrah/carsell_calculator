import type { Metadata } from 'next';
import { ForwardDealPredictor } from '@/components/predictor/ForwardDealPredictor';

export const metadata: Metadata = {
  title: 'Forward Deal Predictor — AutoPrice Pro',
  description:
    'Simulasi harga jual 4 skenario, total HPP, dan kelayakan pasar sebelum membeli mobil bekas.',
};

export default function PredictorPage() {
  return <ForwardDealPredictor />;
}
