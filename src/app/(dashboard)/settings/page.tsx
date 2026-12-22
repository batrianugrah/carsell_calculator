import type { Metadata } from 'next';
import { ShowroomSettings } from '@/components/settings/ShowroomSettings';

export const metadata: Metadata = {
  title: 'Pengaturan — AutoPrice Pro',
};

export default function SettingsPage() {
  return <ShowroomSettings />;
}
