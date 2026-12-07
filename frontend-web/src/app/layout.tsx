import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from '@/features/auth/AuthContext';
import { AppShell } from '@/components/ui/AppShell';
import { FeedbackProvider } from '@/components/ui/Feedback';

const inter = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: 'PlaceTrack — Campus Placement Tracker SaaS',
  description: 'Serverless campus placement drives, applications, interviews, and analytics platform.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Providers>
          <FeedbackProvider>
            <AppShell>{children}</AppShell>
          </FeedbackProvider>
        </Providers>
      </body>
    </html>
  );
}
