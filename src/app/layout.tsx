import type { Metadata, Viewport } from 'next';
import { Orbitron, Rajdhani } from 'next/font/google';
import './globals.css';
import AuthProvider from '@/components/AuthProvider';
import Navbar from '@/components/Navbar';
import SupabaseNotice from '@/components/ui/SupabaseNotice';

const orbitron = Orbitron({ subsets: ['latin'], weight: ['400', '700', '900'], variable: '--font-orbitron' });
const rajdhani = Rajdhani({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-rajdhani' });

export const metadata: Metadata = {
  title: 'NEXUS ARENA — 2187',
  description: 'Combat en arène multijoueur dans un futur néon. Jouable dans le navigateur.',
};

export const viewport: Viewport = { themeColor: '#05060d' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${orbitron.variable} ${rajdhani.variable}`}>
      <body className="min-h-screen">
        <AuthProvider>
          <SupabaseNotice />
          <Navbar />
          <main>{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
