// Garde le site dans l'appareil : il s'ouvre sans connexion, puis cherche une version plus récente pour l'ouverture suivante.
const garder = async () => {
  const cache = await caches.open('coran'), etiquette = (await cache.match('./'))?.headers.get('etag');
  // Avec l'étiquette, le serveur répond « inchangé » au lieu de renvoyer 6,7 Mo à chaque ouverture
  const page = await fetch('./', etiquette ? { headers: { 'If-None-Match': etiquette } } : {});
  if (page.ok) await cache.put('./', page);
};
addEventListener('install', e => e.waitUntil(garder()));
addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(caches.match('./').then(page => page ?? fetch(e.request)));
  e.waitUntil(garder().catch(() => {}));  // sans connexion, la version gardée suffit
});
