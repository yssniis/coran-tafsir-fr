// Garde le site dans l'appareil : il s'ouvre sans connexion, puis cherche une version plus récente pour l'ouverture suivante.
const garder = async () => {
  const cache = await caches.open('coran'), etiquette = (await cache.match('./'))?.headers.get('etag');
  // Avec l'étiquette, le serveur répond « inchangé » au lieu de renvoyer 6,7 Mo à chaque ouverture
  const page = await fetch('./', etiquette ? { headers: { 'If-None-Match': etiquette } } : {});
  if (page.ok) await cache.put('./', page);
};
// Une page de cours, vue une fois, reste dans l'appareil. shortcut: celles d'un cours remplacé y restent aussi, à vider si elles finissent par peser
const pageDeCours = async e => {
  const cache = await caches.open('coran'), gardee = await cache.match(e.request);
  if (gardee) return gardee;
  const page = await fetch(e.request);
  if (page.status === 200) e.waitUntil(cache.put(e.request, page.clone()).catch(() => {}));  // appareil plein : elle s'affiche quand même
  return page;
};
addEventListener('install', e => {
  skipWaiting();
  e.waitUntil(garder());
});
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  if (e.request.url.includes('/cours/')) {  // ouverte seule dans un onglet, une page reste un fichier ordinaire
    if (e.request.destination === 'image') e.respondWith(pageDeCours(e));
    return;
  }
  if (e.request.mode !== 'navigate') return;
  e.respondWith(caches.match('./').then(page => page ?? fetch(e.request)));
  e.waitUntil(garder().catch(() => {}));  // sans connexion, la version gardée suffit
});
