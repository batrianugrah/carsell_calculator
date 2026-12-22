import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AutoPrice Pro — Sistem Harga Dinamis Showroom Mobil Bekas',
  description:
    'Platform penentuan harga dinamis, HPP riil, simulasi kredit, dan optimasi penjualan showroom mobil bekas di Indonesia.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
