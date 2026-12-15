import './globals.css';
import './polish.css';
import './beta.css';
import Script from 'next/script';
import { GTM_ID, gtmBootstrap } from '../lib/analytics';
export const metadata = { title: 'RADMIO · Your AI team. Real results.', description: 'AI workforce by Radman Labs' };
export default function Layout({children}:{children:React.ReactNode}) {
  const enableTagManager=process.env.ENABLE_GTM==='true';
  return <html lang="en"><body>
    {enableTagManager&&<noscript><iframe src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`} height="0" width="0" style={{display:'none',visibility:'hidden'}} title="Google Tag Manager" /></noscript>}
    {children}
    {enableTagManager&&<Script id="radmio-gtm-bootstrap" strategy="afterInteractive">{gtmBootstrap}</Script>}
  </body></html>;
}
