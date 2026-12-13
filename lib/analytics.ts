export const GTM_ID = 'GTM-NQ54F525';
// Initialize before requesting the container. No account fields or secrets are pushed.
export const gtmBootstrap = `
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function(){window.dataLayer.push(arguments);};
window.gtag('js', new Date());
window.dataLayer.push({'gtm.start': Date.now(), event: 'gtm.js'});
(function(d){
  if (d.getElementById('radmio-gtm-container')) return;
  var s = d.createElement('script');
  s.id = 'radmio-gtm-container';
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=${GTM_ID}';
  d.head.appendChild(s);
})(document);`;
