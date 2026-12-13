import './globals.css';
import './polish.css';
import Script from 'next/script';
import { GTM_ID, gtmBootstrap } from '../lib/analytics';
export const metadata = { title: 'RADMIO · Your AI team. Real results.', description: 'AI workforce by Radman Labs' };
export default function Layout({children}:{children:React.ReactNode}) { return <html lang="en"><body><noscript><iframe src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`} height="0" width="0" style={{display:'none',visibility:'hidden'}} title="Google Tag Manager" /></noscript>{children}<Script id="radmio-gtm-bootstrap" strategy="afterInteractive">{gtmBootstrap}</Script></body></html> }
