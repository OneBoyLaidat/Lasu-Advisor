import type { Metadata } from 'next';
import './styles.css';
export const metadata: Metadata = { title: 'LASU Advisor', description: 'Academic advising and result intelligence' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
