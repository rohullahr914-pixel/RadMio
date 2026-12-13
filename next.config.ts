import type { NextConfig } from 'next';
const config:NextConfig={poweredByHeader:false,turbopack:{root:process.cwd()},outputFileTracingRoot:process.cwd(),outputFileTracingIncludes:{'/api/**':['./prisma/supabase-ca.crt']},async headers(){return [{source:'/(.*)',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'X-Frame-Options',value:'DENY'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'}]}]}};
export default config;
