// node --test test.js — ouvre coran.html comme le fera l'utilisateur : depuis le disque, réseau coupé.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { execFileSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const http = require('node:http');
const { chromium } = require('playwright');

const TELEPHONE = { width: 390, height: 844 }, ORDINATEUR = { width: 1280, height: 800 };
const VOEUX = readFileSync(`${__dirname}/voeux.txt`, 'utf8').trim().split('\n');
const COURS = readdirSync(`${__dirname}/cours`).sort((a, b) => parseInt(a) - parseInt(b)).map(nom => {
  const texte = execFileSync('pdftotext', [`${__dirname}/cours/${nom}`, '-'], { encoding: 'utf8' });
  return { id: `cours-${parseInt(nom)}`, pages: texte.split('\f').slice(0, -1) };
});
let navigateur;
before(async () => { navigateur = await chromium.launch(); });
after(() => navigateur.close());

async function ouvrir(ancre = '', options = {}) {
  const page = await (await navigateur.newContext({ offline: true, viewport: TELEPHONE, ...options })).newPage();
  page.setDefaultTimeout(10_000);
  page.requetes = [];
  page.erreurs = [];
  page.on('request', r => page.requetes.push(r.url()));
  page.on('pageerror', e => page.erreurs.push(e.message));
  await page.goto(`file://${__dirname}/coran.html${ancre}`);
  return page;
}
const visibles = (page, selecteur) =>
  page.locator(selecteur).evaluateAll(els => els.filter(e => e.checkVisibility()).map(e => e.id));

// Tape une recherche et attend son bilan
async function chercher(page, mots) {
  await page.locator('#bilan').evaluate(e => { e.textContent = ''; });
  await page.locator('#mots').fill(mots);
  await page.waitForFunction(() => document.querySelector('#bilan').textContent);
}
// Attend que toutes les pages d'un cours soient affichées
const affiche = (page, id) => page.waitForFunction(id => [...document.querySelectorAll(`#${id} img`)].every(i => i.naturalWidth), id);
const liens = (page, selecteur) => page.locator(selecteur).evaluateAll(as => as.filter(a => a.checkVisibility()).map(a => a.hash.slice(1)));

// La teinte de fond, commune à toutes les pages du site
const teinte = page => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
// Le nouveau thème arrive par une animation, juste après le clic
const choisir = async (page, nom) => {
  await page.getByLabel(nom).check();
  await page.waitForFunction(() => document.documentElement.className === document.querySelector('#theme :checked').id);
};

// Sert en-ligne/ comme un hébergeur : dans un sous-dossier, avec une étiquette par version, et rien à renvoyer si le navigateur l'a déjà
async function heberger() {
  const types = { '': 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', png: 'image/png', webp: 'image/webp' };
  const site = { page: readFileSync(`${__dirname}/en-ligne/index.html`, 'utf8') };
  site.serveur = http.createServer((req, res) => {
    const fichier = decodeURI(req.url).replace('/coran/', ''), contenu = fichier ? (fichier === 'sw.js' && site.gardien) || readFileSync(`${__dirname}/en-ligne/${fichier}`) : site.page;
    const etag = `"${contenu.length}"`, statut = req.headers['if-none-match'] === etag ? 304 : 200;
    res.writeHead(statut, { 'content-type': types[fichier.split('.').pop()], etag, 'cache-control': 'public, max-age=0, must-revalidate' }).end(statut === 200 ? contenu : '');
    if (!fichier) site.serveur.emit('page', statut);
  });
  await new Promise(pret => site.serveur.listen(0, 'localhost', pret));
  site.adresse = `http://localhost:${site.serveur.address().port}/coran/`;
  site.couper = () => { site.serveur.close(); site.serveur.closeAllConnections(); };
  site.contexte = await navigateur.newContext({ viewport: TELEPHONE });
  site.ouvrir = async (ancre = '') => {
    const page = await site.contexte.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(site.adresse + ancre);
    return page;
  };
  return site;
}

describe('coran.html', { concurrency: 4 }, () => {
  test('les 114 sourates et 6236 versets ont tous arabe, traduction et tafsir', async () => {
    const page = await ouvrir();
    const bilan = await page.evaluate(() => {
      const versets = [...document.querySelectorAll('article')];
      const vide = e => !e?.textContent.trim();
      return {
        sourates: document.querySelectorAll('section[id^=s]').length,
        versets: versets.length,
        incomplets: versets.filter(v => ['.ar', '.fr', '.tafsir'].some(c => vide(v.querySelector(c)))).map(v => v.id),
      };
    });
    assert.deepEqual(bilan, { sourates: 114, versets: 6236, incomplets: [] });
  });

  // Extraits relevés à la main sur quranenc.com
  for (const [id, arabe, traduction, tafsir] of [
    ['v1-7', 'صِرَٰطَ ٱلَّذِينَ أَنۡعَمۡتَ عَلَيۡهِمۡ', 'Le chemin de ceux que Tu as comblés de faveurs', 'La voie droite, évoquée précédemment'],
    ['v2-255', 'ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ ٱلۡحَيُّ ٱلۡقَيُّومُ', 'Point de divinité à part Lui, le Vivant', 'Ni somnolence ni sommeil ne le saisissent en raison de la perfection de Sa vie'],
    ['v9-1', 'بَرَآءَةٞ مِّنَ ٱللَّهِ وَرَسُولِهِۦٓ', 'Désaveu de la part d’Allah et de Son Messager', 'une déclaration de caducité des pactes'],
    ['v114-6', 'مِنَ ٱلۡجِنَّةِ وَٱلنَّاسِ', 'soit un djinn, ou un être humain', 'peut être un être humain comme il peut être un djinn'],
  ]) test(`${id} porte son propre texte et son propre tafsir`, async () => {
    const verset = (await ouvrir()).locator(`#${id}`);
    assert.ok((await verset.locator('.ar').textContent()).normalize('NFD').startsWith(arabe.normalize('NFD')));
    assert.ok((await verset.locator('.fr').textContent()).includes(traduction));
    assert.ok((await verset.locator('.tafsir').textContent()).includes(tafsir));
  });

  test('un clic sur la fiche déroule le tafsir, un second le replie', async () => {
    const verset = (await ouvrir('#s1')).locator('#v1-2');
    assert.equal(await verset.locator('.tafsir').isVisible(), false);
    await verset.locator('summary').click();
    await verset.locator('.tafsir').waitFor({ state: 'visible' });
    await verset.locator('summary').click();
    await verset.locator('.tafsir').waitFor({ state: 'hidden' });
  });

  test('toucher le verset déroule aussi sa fiche, sans ouvrir les autres', async () => {
    const page = await ouvrir('#s1');
    await page.locator('#v1-3 .ar').click();
    assert.deepEqual(await page.locator('details[open]').evaluateAll(d => d.map(e => e.closest('article').id)), ['v1-3']);
  });

  for (const [geste, selectionner] of [
    ['glisser', async (page, b) => { await page.mouse.move(b.x + 2, b.y + 12); await page.mouse.down(); await page.mouse.move(b.x + 150, b.y + 12, { steps: 5 }); await page.mouse.up(); }],
    ['double-cliquer', (page, b) => page.mouse.dblclick(b.x + 20, b.y + 12)],
    ['triple-cliquer', (page, b) => page.mouse.click(b.x + 20, b.y + 12, { clickCount: 3 })],
  ]) test(`${geste} pour copier du texte ne déroule rien`, async () => {
    const page = await ouvrir('#s1');
    await page.locator('#v1-6 .fr').scrollIntoViewIfNeeded();
    await selectionner(page, await page.locator('#v1-6 .fr').boundingBox());
    assert.notEqual(await page.evaluate(() => getSelection().toString().trim()), '');
    assert.equal(await page.locator('details[open]').count(), 0);
  });

  for (const [appareil, viewport] of Object.entries({ telephone: TELEPHONE, ordinateur: ORDINATEUR })) {
    test(`${appareil} : l’accueil, puis une seule sourate, puis retour à la liste`, async () => {
      const page = await ouvrir('', { viewport });
      assert.deepEqual(await visibles(page, 'section'), ['accueil']);
      await page.locator('#sourates a[href="#s36"]').click();
      assert.deepEqual(await visibles(page, 'section'), ['s36']);
      await page.locator('#s36 a[href="#sourates"]').click();
      assert.deepEqual(await visibles(page, 'section'), ['accueil']);
      // la liste revient à hauteur de la sourate qu'on lisait
      await page.waitForFunction(() => { const r = document.querySelector('#sourates [aria-current][href="#s36"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    });

    test(`${appareil} : au milieu d’Al-Baqara, sauter à un autre verset`, async () => {
      const page = await ouvrir('#v2-100', { viewport });
      await page.locator('#s2 .barre button').click();
      await page.locator('#aller-2 a', { hasText: /^255$/ }).click();
      await page.locator('#aller-2').waitFor({ state: 'hidden' });
      const haut = await page.locator('#v2-255').evaluate(e => e.getBoundingClientRect().top);
      assert.ok(haut >= 0 && haut < 150, `#v2-255 est à ${haut} px`);
    });
  }

  for (const [appareil, viewport, infos] of [['telephone', TELEPHONE, '#kachf .qui'], ['ordinateur', ORDINATEUR, '.notice']])
    test(`${appareil} : l’onglet 3’ilm, à côté de Thème, ouvre la page du livre, sa couverture à côté des infos`, async () => {
      const page = await ouvrir('#v2-140', { viewport }), cadre = selecteur => page.locator(selecteur).boundingBox();
      await page.locator('#s2 .barre a').click();
      await page.evaluate(() => scrollTo(0, 0));
      const onglets = async () => {
        const [ilm, theme] = [await cadre('#ilm'), await cadre('#theme')];
        assert.ok(ilm.y === 0 && theme.y === 0 && ilm.x >= 0 && ilm.x + ilm.width <= theme.x && theme.x - ilm.x - ilm.width < 16 && theme.x + theme.width <= viewport.width, JSON.stringify([ilm, theme]));
        return [ilm.height, theme.height];
      };
      const [hauteur, pareille] = await onglets();
      assert.ok(hauteur === pareille && hauteur >= 44);
      assert.equal(await page.locator('#ilm summary').textContent(), '3’ilm');
      await page.locator('#ilm summary').click();
      await onglets();
      await page.getByRole('link', { name: 'La Dissipation des ambiguïtés' }).click();
      assert.deepEqual(await visibles(page, 'section'), ['kachf']);
      assert.equal(await page.locator('#onglets [open]').count(), 0, 'refermé, même si l’on revient en arrière d’un geste');
      const livre = await cadre('#kachf .livre'), notice = await cadre(infos);
      assert.ok(notice.x >= livre.x + livre.width && notice.y < livre.y + livre.height && livre.y < notice.y + notice.height, JSON.stringify([livre, notice]));
      const infosDuLivre = await page.locator('.notice').textContent();
      for (const info of ['Muhammad ibn ‘Abd al-Wahhâb', 'Sâlih ibn Fawzân al-Fawzân', 'Ibn Badis'])
        assert.ok(infosDuLivre.replace(/\u2060/g, '').includes(info), info);
      assert.ok(infosDuLivre.includes('ISBN 979-10-91925-51-8'), 'l’ISBN se copie sans signe invisible');
      // la photo de la couverture s'affiche, sans être étirée
      const ecart = await page.locator('#kachf .livre').evaluate(async livre => {
        const image = new Image();
        image.src = getComputedStyle(livre, '::before').backgroundImage.slice(5, -2);
        await image.decode();
        return image.naturalWidth / image.naturalHeight - livre.clientWidth / livre.clientHeight;
      });
      assert.ok(Math.abs(ecart) < .005, `${ecart}`);
      // parcourir cette page ne fait pas perdre le verset où l'on en était
      await page.locator('#kachf footer').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.locator('#kachf .barre a').click();
      assert.deepEqual(await visibles(page, 'section'), ['accueil']);
      assert.equal(await page.locator('#reprendre').getAttribute('href'), '#v2-140');
      await page.goBack();
      await page.getByRole('link', { name: 'Âl ‘Imrân, verset 7' }).click();
      assert.deepEqual(await visibles(page, 'section'), ['s3']);
      assert.deepEqual(page.erreurs, []);
    });

  for (const [appareil, viewport] of [['telephone', TELEPHONE], ['ordinateur', ORDINATEUR]])
    test(`${appareil} : chaque PDF du dossier cours/ a sa ligne sur la page du livre, et s’affiche dès qu’on la touche`, async t => {
      const site = await heberger();
      t.after(site.couper);
      const page = await site.ouvrir('#kachf');
      await page.setViewportSize(viewport);
      const lignes = page.locator('.liste a');
      assert.equal(await lignes.count(), COURS.length);
      for (const [n, { id, pages }] of COURS.entries()) {
        await lignes.nth(n).scrollIntoViewIfNeeded();
        assert.ok(await lignes.nth(n).locator('img').evaluate(i => i.decode().then(() => i.naturalWidth)), 'un aperçu de sa première page');
        assert.ok(await page.evaluate(id => !performance.getEntriesByName(document.querySelector(`#${id} img`).src).length, id), 'rien à télécharger tant qu’on ne l’ouvre pas');
        await lignes.nth(n).click();
        assert.deepEqual(await visibles(page, 'section'), [id]);
        // rien avant sa première page : ni second titre, ni bouton
        assert.deepEqual(await page.locator(`#${id} :is(a, button, h2)`).allTextContents(), ['Les cours', `Cours ${id.slice(6)}`]);
        const ecart = await page.evaluate(id => {
          const [barre, feuille, image] = ['.barre', '.feuille', 'img'].map(s => document.querySelector(`#${id} ${s}`));
          return feuille.offsetTop + image.offsetTop - barre.offsetTop - barre.offsetHeight;
        }, id);
        assert.ok(ecart >= 0 && ecart <= 40, `la première page suit la barre : ${ecart} px`);
        // toutes ses pages arrivent, même celles du bas : il sera ensuite lisible sans connexion
        await affiche(page, id);
        const images = await page.locator(`#${id} img`).evaluateAll(is => is.map(i => ({ alt: i.alt, prevue: [+i.getAttribute('width'), +i.getAttribute('height')], vraie: [i.naturalWidth, i.naturalHeight], large: i.clientWidth })));
        assert.equal(images.length, pages.length);
        for (const [k, { alt, prevue, vraie, large }] of images.entries()) {
          // une image ne se lit pas à voix haute : sa description porte le texte de la page, sans l'arabe, que l'extraction abîme
          assert.ok(alt.startsWith(`Page ${k + 1} sur ${pages.length}`));
          assert.deepEqual(pages[k].match(/\p{Script=Latin}{5,}/gu)?.filter(mot => !alt.includes(mot)) ?? [], []);
          assert.doesNotMatch(alt, /\p{Script=Arabic}/u);
          assert.deepEqual(prevue, vraie, 'sa place est réservée, rien ne saute');
          assert.ok(large <= 736 && large >= Math.min(viewport.width - 24, 560), `${large} px`);
          assert.ok(vraie[0] >= 1240, 'assez fine pour être agrandie');
        }
        assert.ok(await page.locator(`#${id} img`).evaluateAll(is => Math.min(...is.map(i => {
          const haut = Math.round(200 * i.naturalHeight / i.naturalWidth), c = new OffscreenCanvas(200, haut).getContext('2d');
          c.drawImage(i, 0, 0, 200, haut);
          const { data } = c.getImageData(0, 0, 200, haut), blanche = x => Array.from({ length: haut }, (_, y) => data[4 * (200 * y + x)]).every(v => v > 230);
          let x = 0;
          while (x < 100 && blanche(x) && blanche(199 - x)) x++;
          return x;
        }))) <= 10 || images[0].vraie[0] === 1240, 'sur un téléphone, ses marges blanches ne rapetissent pas le texte (au plus un tiers de la page est rogné)');
        await page.locator(`#${id} .barre a`).click();
        assert.deepEqual(await visibles(page, 'section'), ['kachf']);
        assert.ok((await page.getByRole('heading', { name: 'Les cours' }).boundingBox()).y < viewport.height / 2);
      }
    });

  test('sans connexion, un cours jamais ouvert le dit, et s’affiche dès qu’elle revient', async () => {
    const page = await ouvrir('#kachf'), [{ id }] = COURS, avis = page.locator(`#${id} [role=status]`);
    await page.locator('.liste a').first().click();
    await avis.filter({ hasText: 'connexion' }).waitFor();
    // ouvert comme un simple fichier, le site va chercher ses cours à son adresse
    await page.route('https://yssniis.github.io/coran-tafsir-fr/cours/**', route => route.fulfill({ path: `${__dirname}/en-ligne/${decodeURI(route.request().url()).split('/coran-tafsir-fr/')[1]}` }));
    await page.context().setOffline(false);
    await affiche(page, id);
    await avis.waitFor({ state: 'hidden' });
    assert.deepEqual(page.erreurs, []);
  });

  test('l’accueil propose Al-Fâtiha, puis le dernier verset lu', async () => {
    const page = await ouvrir('', { viewport: ORDINATEUR });
    const reprendre = page.locator('#reprendre');
    assert.equal(await reprendre.getAttribute('href'), '#s1');
    await page.goto(`file://${__dirname}/coran.html#v2-140`);
    await page.locator('#v2-142').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top - 40));
    await page.waitForFunction(() => localStorage.lecture === 'v2-142');
    await page.goto('about:blank');
    await page.goto(`file://${__dirname}/coran.html`);
    assert.equal(await reprendre.getAttribute('href'), '#v2-142');
    assert.match(await reprendre.textContent(), /Al-Baqara, verset 142/);
    await reprendre.click();
    assert.deepEqual(await visibles(page, 'section'), ['s2']);
  });

  test('lire et dérouler un tafsir marche sans JavaScript', async () => {
    const page = await ouvrir('', { javaScriptEnabled: false });
    await page.locator('#sourates a[href="#s112"]').click();
    await page.locator('#v112-1 summary').click();
    await page.locator('#v112-1 .tafsir').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#v1-1').isVisible(), false);
    // ni champ ni signet : ils seraient sans effet
    assert.equal(await page.locator('.signet').count(), 0);
    await page.goto(`file://${__dirname}/coran.html`);
    assert.equal(await page.locator('#recherche, #favoris').filter({ visible: true }).count(), 0);
    // les thèmes, eux, n'ont pas besoin de JavaScript
    const bleu = await teinte(page);
    await page.locator('#theme summary').click();
    await page.waitForTimeout(600);  // le volet se déroule
    await page.getByLabel('Vert').check({ force: true });  // sans JavaScript, Playwright attendrait une image qui ne vient pas
    assert.notEqual(await teinte(page), bleu);
    // ni l'autre onglet, dont la place est prise à celui-ci, ni la page de son livre
    await page.locator('#ilm summary').click();
    assert.deepEqual(await page.locator('#onglets [open]').evaluateAll(d => d.map(e => e.id)), ['ilm']);
    await page.waitForTimeout(600);
    await page.locator('#ilm a').click();
    assert.equal(await page.locator('#kachf').isVisible(), true);
    await page.locator('.liste a').first().click();
    assert.equal(await page.locator(`#${COURS[0].id}`).isVisible(), true);
  });

  test('chercher un mot trouve tous ses versets, sans accents ni majuscules', async () => {
    const page = await ouvrir('', { viewport: ORDINATEUR });
    for (const mot of ['priere', 'coeur', 'patience', 'loi']) {
      await chercher(page, mot.toUpperCase());
      while (await page.locator('#trouves button').count()) await page.locator('#trouves button').first().click();
      // même question posée autrement : on découpe chaque texte en mots
      const [versets, fiches] = await page.evaluate(mot => {
        const contient = e => e?.textContent.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').split(/[^a-z]+/).some(m => m.startsWith(mot));
        const tous = [...document.querySelectorAll('article')], versets = tous.filter(v => contient(v.querySelector('.fr')));
        const fiches = tous.filter(v => !versets.includes(v) && (contient(v.querySelector('.tafsir')) || contient(v.querySelector('.notes'))));
        return [versets, fiches].map(l => l.map(v => v.id).sort());
      }, mot);
      assert.ok(versets.length && fiches.length);
      assert.deepEqual((await liens(page, '#trouves .versets:not(.fiches) a')).sort(), versets);
      assert.deepEqual((await liens(page, '#trouves .fiches a')).sort(), fiches);
    }
  });

  test('le mot exact passe avant ses dérivés : « fer » avant « feront »', async () => {
    const page = await ouvrir();
    await chercher(page, 'fer');
    assert.equal(await page.locator('#trouves mark').first().textContent(), 'fer');
    await chercher(page, 'نور');
    assert.equal((await page.locator('#trouves mark').first().textContent()).replace(/\p{M}/gu, ''), 'نور');
  });

  test('un verset copié-collé en entier se retrouve, avec ses voyelles ou ses renvois', async () => {
    const page = await ouvrir();
    for (const [id, classe] of [['v4-4', '.fr'], ['v7-8', '.fr'], ['v2-255', '.ar']]) {
      await chercher(page, await page.locator(`#${id} ${classe}`).textContent());
      assert.deepEqual(await liens(page, '#trouves a'), [id]);
    }
  });

  test('les extraits n’affichent pas les renvois vers des notes absentes', async () => {
    const page = await ouvrir();
    await chercher(page, 'délier les jougs');
    assert.match(await page.locator('#v2-177 .fr').textContent(), /jougs\[1\]/);
    assert.match(await page.locator('#trouves [href="#v2-177"]').textContent(), /délier les jougs,/);
  });

  test('une référence mène à son verset, de quelque façon qu’on l’écrive', async () => {
    const page = await ouvrir();
    for (const reference of ['2.255', '(2:255)', 'baqara 255', 'Sourate 2, verset 255', 'Ayat al-Koursi', 'le verset du Trône', 'آية الكرسي', '2:255']) {
      await chercher(page, reference);
      assert.deepEqual(await liens(page, '#accueil li a'), ['v2-255'], reference);
    }
    await page.locator('#mots').press('Enter');
    await page.locator('#v2-255').waitFor({ state: 'visible' });
  });

  test('un passage « 2:255-257 » donne ses trois versets', async () => {
    const page = await ouvrir();
    for (const passage of ['2:255-257', 'sourate 2, versets 255 à 257']) {
      await chercher(page, passage);
      assert.deepEqual(await liens(page, '#trouves a'), ['v2-255', 'v2-256', 'v2-257'], passage);
    }
  });

  test('Entrée mène aussi au verset quand on a déjà des favoris', async () => {
    const page = await ouvrir('#v1-1');
    await page.locator('#v1-1 .signet').click();
    await page.locator('#s1 .barre a').click();
    await chercher(page, '2:255');
    await page.locator('#mots').press('Enter');
    await page.locator('#v2-255').waitFor({ state: 'visible' });
  });

  test('les petits mots ne cachent aucun verset : « les anges » vaut « anges »', async () => {
    const page = await ouvrir();
    const bilans = [];
    for (const mots of ['anges', 'les anges', 'nous ne pas des anges']) {
      await chercher(page, mots);
      bilans.push(await page.locator('#bilan').textContent());
    }
    assert.match(bilans[0], /versets/);
    assert.deepEqual(new Set(bilans).size, 1, bilans.join(' / '));
  });

  test('depuis le bas de la liste, une recherche montre ses premiers résultats', async () => {
    const page = await ouvrir();
    await page.locator('#sourates [href="#s110"]').scrollIntoViewIfNeeded();
    await chercher(page, 'miséricorde');
    const premier = await page.locator('#trouves a').first().boundingBox();
    assert.ok(premier.y > 0 && premier.y < 500, `premier résultat à ${premier.y} px`);
    // et effacer depuis le bas des résultats ramène en haut des sourates
    await page.locator('#trouves li').last().scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Effacer' }).click();
    await page.waitForFunction(() => { const y = document.querySelector('#titre-sourates').getBoundingClientRect().top; return y > 0 && y < 500; });
  });

  test('une sourate se retrouve par son nom, son sens ou son numéro', async () => {
    const page = await ouvrir();
    for (const [mots, id] of [['kahf', 's18'], ['la caverne', 's18'], ['18', 's18'], ['18:', 's18'], ['الكهف', 's18'], ['sourate al-moulk', 's67'], ['Yassine', 's36'], ['baqarah', 's2'], ['Ach-Chams', 's91'], ['Youssef', 's12'], ['El Hadj', 's22'], ['Mohamed', 's47'], ['Mohammed', 's47'], ['Errahmane', 's55'], ['Al-Lahab', 's111']]) {
      await chercher(page, mots);
      assert.deepEqual(await liens(page, '#sourates ol a'), [id], mots);
    }
  });

  test('un mot du texte n’est pas pris pour un nom de sourate qui lui ressemble', async () => {
    const page = await ouvrir();
    for (const mot of ['Allah', 'fille', 'Moussa', 'facilité', 'année']) {
      await chercher(page, mot);
      assert.deepEqual(await liens(page, '#sourates ol a'), [], mot);
    }
  });

  test('l’arabe se cherche sans voyelles, dans l’orthographe du clavier', async () => {
    const page = await ouvrir();
    for (const [mots, id] of [['ذلك الكتاب', 'v2-2'], ['يقيمون الصلاة', 'v2-3'], ['الليل سرمدا', 'v28-71'], ['أفرأيتم اللات', 'v53-19'], ['يسألونك الأهلة', 'v2-189']]) {
      await chercher(page, mots);
      assert.ok((await liens(page, '#trouves a')).includes(id), mots);
    }
  });

  test('un résultat du tafsir ouvre la fiche, et le retour ramène aux résultats', async () => {
    const page = await ouvrir();
    await chercher(page, 'prière');
    const lien = page.locator('#trouves .fiches a').nth(12), id = await lien.evaluate(a => a.hash.slice(1));
    await lien.click();
    await page.locator(`#${id} .tafsir`).waitFor({ state: 'visible' });
    await page.locator(`#${id} .signet`).click();
    await page.locator(`section:has(#${id}) .barre a`).click();
    const sousLesYeux = () => page.waitForFunction(id => { const r = document.querySelector(`#trouves [href="#${id}"]`).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, id);
    await sousLesYeux();
    assert.equal(await page.locator('#mots').inputValue(), 'prière');
    // avec la touche Retour du téléphone aussi
    await lien.click();
    await page.locator(`#${id}`).waitFor({ state: 'visible' });
    await page.goBack();
    await sousLesYeux();
  });

  test('sans résultat la page le dit, et effacer ramène les 114 sourates', async () => {
    const page = await ouvrir();
    await chercher(page, '<img src=x onerror=alert(1)>zzz');
    assert.match(await page.locator('#bilan').textContent(), /Aucun résultat/);
    assert.equal((await liens(page, '#accueil li a')).length, 0);
    await page.getByRole('button', { name: 'Effacer' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('#sourates li')].every(li => li.checkVisibility()));
    assert.equal(await page.locator('#trouves').isVisible(), false);
    assert.deepEqual(page.erreurs, []);
  });

  test('un signet garde le verset en favori après fermeture, un second appui le retire', async () => {
    const page = await ouvrir('#v2-255');
    const signet = p => p.locator('#v2-255 .signet');
    await signet(page).click();
    assert.equal(await signet(page).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('details[open]').count(), 0);
    const contexte = page.context();
    await page.close();
    const demain = await contexte.newPage();
    await demain.goto(`file://${__dirname}/coran.html`);
    await demain.locator('#favoris summary').click();
    assert.equal(await demain.locator('#avis').isVisible(), false);
    assert.match(await demain.locator('#favoris li').textContent(), /Al-Baqara, verset 255.*Point de divinité/s);
    await demain.locator('#favoris a').click();
    await signet(demain).click();
    assert.equal(await signet(demain).getAttribute('aria-pressed'), 'false');
    await demain.locator('#s2 .barre a').click();
    assert.equal(await demain.locator('#favoris li').count(), 0);
  });

  test('un favori retiré depuis la liste par erreur se remet aussitôt', async () => {
    const page = await ouvrir('#v1-2');
    await page.locator('#v1-2 .signet').click();
    await page.locator('#s1 .barre a').click();
    await page.locator('#favoris summary').click();
    const signet = page.locator('#favoris .signet');
    await signet.click();
    assert.equal(await page.evaluate(() => localStorage.favoris), '');
    await signet.click();
    assert.equal(await page.evaluate(() => localStorage.favoris), 'v1-2');
  });

  test('ouvrir le site ne réécrit jamais les favoris : une lecture en retard ne peut pas les effacer', async () => {
    const page = await ouvrir();
    await page.addInitScript(() => {
      const vraie = localStorage;
      window.ecrits = [];
      Object.defineProperty(window, 'localStorage', { value: new Proxy(vraie, {
        get: (_, cle) => vraie[cle],
        set: (_, cle, valeur) => { window.ecrits.push(cle); vraie[cle] = valeur; return true; },
      }) });
    });
    await page.reload();
    const ecrits = await page.evaluate(() => window.ecrits);
    assert.ok(ecrits.length && !ecrits.includes('favoris'), `écrits : ${ecrits}`);
  });

  test('des favoris illisibles n’empêchent rien', async () => {
    const page = await ouvrir();
    await page.evaluate(() => { localStorage.favoris = 'v999-1 <b> v1-1'; });
    await page.reload();
    assert.match(await page.locator('#favoris summary').textContent(), /1 verset/);
    assert.deepEqual(page.erreurs, []);
  });

  test('l’onglet des thèmes, en haut à droite de l’accueil, change tout le site et retient le choix', async () => {
    const page = await ouvrir();
    const onglet = await page.locator('#theme').boundingBox();
    assert.ok(onglet.y === 0 && onglet.x > 390 / 2 && onglet.x + onglet.width <= 390 && onglet.height >= 44);
    await page.locator('#theme summary').click();
    assert.deepEqual((await page.locator('#theme label').allTextContents()).map(n => n.trim()), ['Bleu', 'Vert', 'Rose (pour Manel)']);
    const teintes = [await teinte(page)];
    for (const nom of ['Vert', 'Rose (pour Manel)']) {
      await choisir(page, nom);
      teintes.push(await teinte(page));
    }
    assert.equal(new Set(teintes).size, 3);
    await page.locator('dialog[open]').waitFor();
    const contexte = page.context();
    await page.close();
    const demain = await contexte.newPage();
    await demain.goto(`file://${__dirname}/coran.html#s36`);
    assert.equal(await teinte(demain), teintes[2]);
    // la barre du navigateur suit, y compris quand le téléphone passe en mode nuit
    const barre = () => demain.locator('[name=theme-color]').evaluateAll(m => [...new Set(m.map(e => e.content))]);
    assert.deepEqual(await barre(), [teintes[2]]);
    await demain.emulateMedia({ colorScheme: 'dark' });
    await demain.waitForFunction(jour => document.querySelector('[name=theme-color]').content !== jour, teintes[2]);
    assert.deepEqual(await barre(), [await teinte(demain)]);
    assert.equal(await visibles(demain, '#theme').then(v => v.length), 0);
    await demain.locator('#s36 .barre a').click();
    assert.equal(await demain.getByLabel('Rose (pour Manel)', { exact: true }).isChecked(), true);
    assert.equal(await demain.locator('dialog[open]').count(), 0);  // le message du jour a été lu en choisissant le rose
  });

  test('un seul onglet reste ouvert, et il se referme quand on touche ailleurs', async () => {
    const page = await ouvrir();
    await page.locator('#ilm summary').click();
    await page.locator('#theme summary').click();
    assert.equal(await page.locator('#ilm[open]').count(), 0);
    await page.locator('#theme label').nth(1).click();
    assert.equal(await page.locator('#theme[open]').count(), 1);  // on peut comparer les thèmes sans rouvrir
    await page.locator('#accueil h1').click();
    assert.equal(await page.locator('#onglets [open]').count(), 0);
  });

  test('le thème choisi s’affiche d’emblée, sans éclair bleu, même sur un appareil lent', async () => {
    const page = await ouvrir();
    await page.locator('#theme summary').click();
    await choisir(page, 'Vert');
    const vert = await teinte(page), demain = await page.context().newPage();
    await demain.addInitScript(() => {
      window.vues = new Set();
      (function voir() {
        if (document.body) vues.add(getComputedStyle(document.body).backgroundColor);
        requestAnimationFrame(voir);
      })();
    });
    await (await page.context().newCDPSession(demain)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await demain.goto(`file://${__dirname}/coran.html`);
    assert.deepEqual(await demain.evaluate(() => [...vues]), [vert]);
  });

  for (const colorScheme of ['light', 'dark'])
    test(`${colorScheme === 'light' ? 'de jour' : 'de nuit'}, chaque thème reste lisible`, async () => {
      const page = await ouvrir('', { colorScheme });
      await page.locator('#theme summary').click();
      for (const theme of await page.locator('#theme input').all()) {
        await theme.check();
        await page.waitForFunction(id => (document.documentElement.className || 'bleu') === id, await theme.getAttribute('id'));
        const faibles = await page.evaluate(() => {
          const sonde = document.body.appendChild(document.createElement('i'));
          const clarte = nom => {
            // l'arche : son point le plus vif, le ciel à 55 % sur la niche
            sonde.style.color = nom === 'arche' ? 'color-mix(in srgb, var(--ciel) 55%, var(--niche))' : `var(--${nom})`;
            const couleur = getComputedStyle(sonde).color, echelle = couleur.startsWith('color(') ? 1 : 255;
            const [r, v, b] = couleur.match(/[\d.]+/g).map(c => (c /= echelle) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
            return .2126 * r + .7152 * v + .0722 * b;
          };
          const contraste = (a, b) => { const [x, y] = [clarte(a), clarte(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
          return [
            ...['feuille', 'carte', 'fiche'].flatMap(fond => ['titre', 'texte', 'sourdine', 'or-lisible'].map(encre => [encre, fond])),
            ...['niche', 'arche'].flatMap(fond => ['titre-niche', 'sur-niche', 'or-vif'].map(encre => [encre, fond])),
          ].map(([a, b]) => [`${a} sur ${b}`, +contraste(a, b).toFixed(1)]).filter(([, c]) => c < 4.5);
        });
        assert.deepEqual(faibles, [], await theme.getAttribute('id'));
      }
    });

  test('la navigation marche aussi dans l’aperçu d’une appli (page insérée dans un cadre)', async () => {
    const page = await ouvrir();
    await page.goto('about:blank');
    await page.evaluate(html => new Promise(pret => {
      const cadre = document.body.appendChild(document.createElement('iframe'));
      cadre.sandbox = 'allow-scripts';
      cadre.onload = () => pret();
      cadre.srcdoc = html;
    }), readFileSync(`${__dirname}/coran.html`, 'utf8'));
    const cadre = page.frameLocator('iframe');
    await cadre.locator('#sourates a[href="#s36"]').click();
    await cadre.locator('#v36-1').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await cadre.locator('#accueil').isVisible(), false);
    // le stockage y est refusé : le favori vaut pour la visite, et la page prévient
    await cadre.locator('#v36-1 .signet').click();
    await cadre.locator('#s36 .barre a').click();
    assert.match(await cadre.locator('#reprendre').textContent(), /Yâ-Sîn, verset 1/);
    await cadre.locator('#favoris summary').click();
    assert.equal(await cadre.locator('#favoris li').count(), 1);
    assert.equal(await cadre.locator('#avis').isVisible(), true);
  });

  test('la basmala ouvre 112 sourates : ni Al-Fâtiha (verset 1), ni At-Tawba', async () => {
    const page = await ouvrir();
    const sans = await page.evaluate(() => [...document.querySelectorAll('section[id^=s]')].filter(s => !s.querySelector('.basmala')).map(s => s.id));
    assert.deepEqual(sans, ['s1', 's9']);
  });

  test('on enchaîne d’une sourate à l’autre, sans lien mort aux extrémités', async () => {
    const page = await ouvrir();
    const suites = await page.evaluate(() => ['s1', 's2', 's114'].map(s => [...document.querySelectorAll(`#${s} .suite a`)].map(a => a.rel + a.getAttribute('href'))));
    assert.deepEqual(suites, [['next#s2'], ['next#s3', 'prev#s1'], ['prev#s113']]);
    const morts = await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href').slice(1)).filter(id => !document.getElementById(id)));
    assert.deepEqual(morts, []);
  });

  test('aucune requête réseau, aucune erreur', async () => {
    const page = await ouvrir('#s2');
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(page.requetes.filter(u => !/^(file|data):/.test(u)), []);
    assert.deepEqual(page.erreurs, []);
    assert.deepEqual(await page.evaluate(() => [...document.fonts].filter(f => f.status === 'error').length), 0);
  });

  test('les polices embarquées servent vraiment à l’affichage', async () => {
    const page = await ouvrir('#s2');
    await page.evaluate(() => document.fonts.ready);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    for (const selector of ['#s2 h2', '#v2-2 .ar', '#v2-2 .fr', '#v2-2 summary']) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      assert.ok(fonts.length && fonts.every(f => f.isCustomFont), `${selector} : ${fonts.map(f => f.familyName)}`);
    }
    // écrites à la main, la page du livre et celles des cours ne doivent contenir aucun signe absent de ces polices
    for (const [id, nombre] of [['kachf', 40], ...COURS.map(({ id }) => [id, 2])]) {
      await page.evaluate(id => { location.hash = id; }, id);
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: `#${id} :is(h2, h3, p, b, dt, dd, small, span, a)` });
      assert.ok(nodeIds.length > nombre, id);
      for (const nodeId of nodeIds) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId });
        assert.ok(fonts.every(f => f.isCustomFont), `${outerHTML} : ${fonts.map(f => f.familyName)}`);
      }
    }
  });

  test('rien ne déborde ni n’est rogné à 360 px, toutes fiches déroulées', async () => {
    const page = await ouvrir('', { viewport: { width: 360, height: 740 } });
    await page.evaluate(() => { localStorage.favoris = 'v2-255 v2-282'; });
    await page.reload();
    await chercher(page, 'aumône');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
    await page.locator('#mots').fill('');
    await page.locator('#favoris').waitFor({ state: 'visible' });
    const fautes = await page.evaluate(() => [...document.querySelectorAll('section')].flatMap(section => {
      location.hash = section.id;
      section.querySelectorAll('details').forEach(d => { d.open = true; });
      const { scrollWidth } = document.documentElement;
      const rognes = [...section.querySelectorAll('article')].filter(a => a.scrollWidth > a.clientWidth).map(a => a.id);
      return scrollWidth > 360 ? [`${section.id} : ${scrollWidth} px`, ...rognes] : rognes;
    }));
    assert.deepEqual(fautes, []);
    // les infos du livre et des cours tiennent encore quand le texte est affiché deux fois plus grand
    for (const id of ['kachf', COURS[0].id]) {
      await page.evaluate(id => { location.hash = id; document.documentElement.style.fontSize = '200%'; }, id);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, id);
    }
  });

  test('l’accueil est vivant, la lecture reste calme, et rien ne bouge si l’appareil le demande', async () => {
    const mouvements = async reducedMotion => {
      const page = await ouvrir('', { reducedMotion });
      const compter = () => page.evaluate(() => {
        const tous = document.getAnimations();
        return { brefs: tous.length > 0, sansFin: tous.some(a => a.effect.getTiming().iterations === Infinity) };
      });
      const accueil = await compter();
      await page.evaluate(() => { location.hash = '#v2-255'; });
      await page.locator('#v2-255 summary').click();
      const lecture = await compter();
      await page.evaluate(() => { location.hash = '#kachf'; });
      const livre = await compter();
      await page.evaluate(id => { location.hash = id; }, COURS[0].id);
      const cours = await compter();
      await page.evaluate(() => { document.getElementById('vert').click(); });
      await page.waitForFunction(() => document.documentElement.className === 'vert');
      await page.evaluate(() => new Promise(requestAnimationFrame));
      const theme = await compter();
      await page.evaluate(() => { document.getElementById('rose').click(); });
      await page.locator('dialog[open]').waitFor();
      return [accueil, lecture, livre, cours, theme, await compter()];
    };
    const vivant = { brefs: true, sansFin: true }, brefs = { brefs: true, sansFin: false }, rien = { brefs: false, sansFin: false };
    assert.deepEqual(await mouvements('no-preference'), [vivant, brefs, brefs, brefs, brefs, vivant]);
    assert.deepEqual(await mouvements('reduce'), [rien, rien, rien, rien, rien, rien]);
  });

  test('le nouveau thème s’étend depuis l’onglet, et le dernier choisi gagne', async () => {
    const page = await ouvrir();
    await page.locator('#theme summary').click();
    await page.evaluate(() => {
      const billet = document.querySelector('dialog');
      window.ouvertures = 0;
      new MutationObserver(() => { ouvertures += billet.open; }).observe(billet, { attributeFilter: ['open'] });
    });
    const etendues = () => page.evaluate(() => document.getAnimations().filter(a => a.animationName === 'eclore').length);
    await page.locator('#vert').click();
    await page.waitForFunction(() => document.getAnimations().some(a => a.animationName === 'eclore'));
    await page.evaluate(() => ['rose', 'vert', 'bleu', 'rose'].forEach(id => document.getElementById(id).click()));
    await page.waitForFunction(() => document.documentElement.className === 'rose' && !document.getAnimations().some(a => a.animationName === 'eclore'));
    assert.deepEqual([await etendues(), await teinte(page), await page.evaluate(() => localStorage.theme)], [0, 'rgb(255, 199, 228)', 'rose']);
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    // passer sur Rose sans s'y arrêter n'ouvre pas son message
    await page.evaluate(() => ['vert', 'rose', 'bleu'].forEach(id => document.getElementById(id).click()));
    await page.waitForFunction(() => document.documentElement.className === 'bleu' && !document.getAnimations().some(a => a.animationName === 'eclore'));
    assert.equal(await page.evaluate(() => ouvertures), 1);
    assert.deepEqual(page.erreurs, []);
  });

  test('choisir le rose ouvre le message du jour, que seul son bouton referme, et qui se relit en retouchant « Rose »', async () => {
    const page = await ouvrir('', { timezoneId: 'Europe/Paris' });
    await page.clock.setFixedTime('2027-01-02T00:30+01:00');  // minuit passé à Paris, encore la veille en temps universel
    const billet = page.locator('dialog'), bouton = billet.locator('button');
    const toucherRose = async () => {
      await page.locator('#theme').evaluate(onglet => { onglet.open = true; });
      await page.getByLabel('Rose').click();
      await billet.waitFor();
    };
    const fermerPar = async geste => {
      await geste();
      await billet.waitFor({ state: 'hidden' });
    };
    await toucherRose();
    assert.equal(await page.getByRole('dialog', { name: 'Message du jour', exact: true }).getByRole('button', { name: 'Amin, fermer', exact: true }).count(), 1);
    assert.deepEqual([await billet.locator('p').textContent(), await billet.locator('time').textContent()], [VOEUX[1], 'samedi 2 janvier']);
    const largeur = await billet.evaluate(async b => {
      await Promise.all(b.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations < Infinity).map(a => a.finished));
      const image = new Image();
      image.src = getComputedStyle(b).backgroundImage.slice(5, -2);
      await image.decode();
      return image.naturalWidth;
    });
    assert.ok(largeur >= 900);
    for (const [width, height] of [[667, 331], [320, 568], [390, 844]]) {  // téléphone couché, petit, courant
      await page.setViewportSize({ width, height });
      const c = await billet.boundingBox();
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.width <= width && c.y + c.height <= height, `${width} px : ${JSON.stringify(c)}`);
      const coinces = await billet.evaluate((b, voeux) => voeux.filter(voeu => {
        const p = b.querySelector('p');
        p.textContent = voeu;
        const [date, texte, bouton] = [...b.children].map(e => e.getBoundingClientRect()), cadre = b.getBoundingClientRect();
        return texte.top < date.bottom || texte.bottom > bouton.top || bouton.bottom > cadre.bottom - cadre.width * .1
          || texte.left < cadre.left + cadre.width * .1 || texte.right > cadre.right - cadre.width * .1 || p.scrollHeight > p.clientHeight;
      }), VOEUX);
      assert.deepEqual(coinces, [], `${width} px`);
    }
    for (const [width, height] of [[130, 221], [333, 165]]) {  // page très agrandie : le message défile, et le bouton, seule sortie au doigt, reste à l'écran
      await page.setViewportSize({ width, height });
      const { y, height: haut } = await bouton.boundingBox(), message = await billet.locator('p').boundingBox();
      assert.ok(y + haut <= height && message.y + message.height <= y + 1, `${width} px : message jusqu'à ${message.y + message.height}, bouton de ${y} à ${y + haut}`);
    }
    await page.setViewportSize(TELEPHONE);
    const lien = await page.locator('#reprendre').boundingBox(), point = [lien.x + 8, lien.y + lien.height / 2];
    for (const ailleurs of [point, [5, 5]]) {  // sur la carte, au-dessus d'un lien de la page, puis à côté : rien ne se ferme, et la page n'a rien reçu
      await page.mouse.click(...ailleurs);
      assert.deepEqual(await page.evaluate(() => [document.querySelector('dialog').open, location.hash]), [true, '']);
    }
    await fermerPar(() => bouton.click());
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest('a')?.id, point), 'reprendre');
    await page.emulateMedia({ reducedMotion: 'reduce' });  // la suite ne dépend plus des animations
    await toucherRose();
    await fermerPar(() => page.keyboard.press('Escape'));
    await toucherRose();
    await page.keyboard.press('Tab');
    assert.ok(await bouton.evaluate(b => b === document.activeElement));
    await fermerPar(() => page.keyboard.press('Enter'));
    assert.deepEqual(page.erreurs, []);
  });

  test('une lueur fait le tour du filet d’or, sans passer sur le message', async () => {
    const page = await ouvrir(), billet = page.locator('dialog');
    await page.evaluate(() => { document.getElementById('rose').click(); });
    await billet.waitFor();
    assert.equal(await billet.evaluate(b => {
      const tours = b.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations === Infinity || a.finish());
      window.lueur = tours[0];
      return tours.length;
    }), 1);
    // Photographie la carte, la lueur arrêtée à ce moment de son tour, ou éteinte
    const photo = async moment => {
      await page.evaluate(moment => {
        const { delay, duration } = lueur.effect.getTiming();
        lueur.effect.target.style.visibility = moment === undefined ? 'hidden' : '';
        lueur.pause();
        lueur.currentTime = delay + duration * (moment ?? 0);
      }, moment);
      return (await page.screenshot()).toString('base64');
    };
    const eteinte = await photo(), eclaires = [];
    for (const moment of [0, .25, .5, .75]) {
      eclaires.push(await page.evaluate(async photos => {
        const [allumee, eteinte] = await Promise.all(photos.map(async photo => {
          const image = new Image();
          image.src = `data:image/png;base64,${photo}`;
          await image.decode();
          const toile = new OffscreenCanvas(image.width, image.height).getContext('2d');
          toile.drawImage(image, 0, 0);
          return toile.getImageData(0, 0, image.width, image.height);
        }));
        const carte = document.querySelector('dialog').getBoundingClientRect(), p = document.querySelector('dialog p').getBoundingClientRect();
        let droite = 0, bas = 0, surLeMessage = 0;
        for (let k = 0; k < allumee.data.length; k += 4) {
          const lumiere = Math.abs(allumee.data[k + 2] - eteinte.data[k + 2]), x = k / 4 % allumee.width, y = Math.floor(k / 4 / allumee.width);
          if (lumiere < 8) continue;
          droite += lumiere * (x - carte.x - carte.width / 2);
          bas += lumiere * (y - carte.y - carte.height / 2);
          surLeMessage += x > p.left && x < p.right && y > p.top && y < p.bottom;
        }
        return { cote: Math.atan2(droite, -bas) * 180 / Math.PI, surLeMessage };
      }, [await photo(moment), eteinte]));
    }
    const quarts = eclaires.map(({ cote }, k) => (eclaires[(k + 1) % 4].cote - cote + 360) % 360);
    assert.ok(quarts.every(q => q > 45 && q < 135), `un tour dans le sens des aiguilles d'une montre : ${quarts.map(Math.round)}`);
    assert.deepEqual(eclaires.map(e => e.surLeMessage), [0, 0, 0, 0]);
  });

  test('une fois le rose choisi, un nouveau message attend chaque jour à l’ouverture, une seule fois', async () => {
    assert.equal(new Set(VOEUX).size, VOEUX.length);
    const page = await ouvrir('', { timezoneId: 'Europe/Paris' }), contexte = page.context();
    const message = async page => (await page.locator('dialog[open]').locator('time, p').allTextContents()).join(' : ');
    // Vient sur le site à cette heure-là, et rend ce qui attend à l'ouverture
    const venir = async date => {
      await contexte.clock.setFixedTime(date);
      const visite = await contexte.newPage();
      await visite.goto(page.url());
      const lu = await message(visite);
      await visite.close();
      return lu;
    };
    await contexte.clock.setFixedTime('2027-01-01T09:00+01:00');
    await page.locator('#theme summary').click();
    await choisir(page, 'Rose');
    await page.locator('dialog[open]').waitFor();
    assert.equal(await message(page), `vendredi 1er janvier : ${VOEUX[0]}`);
    await page.keyboard.press('Escape');
    assert.equal(await venir('2027-01-01T23:50+01:00'), '');
    assert.equal(await venir('2027-01-02T07:00+01:00'), `samedi 2 janvier : ${VOEUX[1]}`);
    assert.equal(await venir('2027-01-02T07:05+01:00'), '');
    // la liste finie, elle recommence ; l'heure d'été ne décale rien ; une horloge en retard non plus
    assert.equal(await venir('2027-07-14T00:30+02:00'), `mercredi 14 juillet : ${VOEUX[194 % VOEUX.length]}`);
    assert.equal(await venir('2026-12-31T12:00+01:00'), `jeudi 31 décembre : ${VOEUX.at(-1)}`);
    // une page restée ouverte : le message du lendemain attend le retour, une seule fois
    const revenir = async date => {
      await contexte.clock.setFixedTime(date);
      await page.evaluate(() => { document.querySelector('dialog').close(); document.dispatchEvent(new Event('visibilitychange')); });
      return message(page);
    };
    assert.equal(await revenir('2027-01-03T08:00+01:00'), `dimanche 3 janvier : ${VOEUX[2]}`);
    assert.equal(await revenir('2027-01-03T21:00+01:00'), '');
    await page.evaluate(() => { document.getElementById('vert').click(); });
    await page.waitForFunction(() => document.documentElement.className === 'vert');
    assert.equal(await revenir('2027-01-04T08:00+01:00'), '');
    assert.equal(await venir('2027-01-05T08:00+01:00'), '');
    assert.deepEqual(page.erreurs, []);
  });

  test('si l’appareil refuse de retenir le jour lu, le message s’ouvre quand même, sans revenir à chaque retour', async () => {
    const page = await ouvrir();
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('refusé', 'SecurityError'); } }));
    await page.reload();
    await page.locator('#theme summary').click();
    await choisir(page, 'Rose');
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.deepEqual(page.erreurs, []);
  });

  test('en ligne, le site et ses favoris s’ouvrent sans connexion, sans retélécharger à chaque fois', async t => {
    const site = await heberger();
    t.after(site.couper);
    const page = await site.ouvrir('#v2-255');
    await page.locator('#v2-255 .signet').click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.close();
    const demande = once(site.serveur, 'page', { signal: AbortSignal.timeout(10_000) });
    await site.ouvrir();
    assert.deepEqual(await demande, [304]);
    site.couper();
    const avion = await site.ouvrir('#v2-255');
    assert.deepEqual(await visibles(avion, 'section'), ['s2']);
    assert.equal(await avion.locator('#v2-255 .signet').getAttribute('aria-pressed'), 'true');
  });

  test('en ligne, un cours ouvert dès la première visite se relit sans connexion', async t => {
    const site = await heberger(), [{ id }] = COURS;
    t.after(site.couper);
    const page = await site.ouvrir();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.evaluate(id => { location.hash = id; }, id);
    await affiche(page, id);
    await page.close();
    site.couper();
    await affiche(await site.ouvrir(`#${id}`), id);
  });

  test('en ligne, un visiteur venu avant les cours relit aussi sans connexion celui qu’il ouvre', async t => {
    const site = await heberger(), [{ id }] = COURS;
    t.after(site.couper);
    // le gardien d'alors ne gardait pas les cours : le nouveau doit le relever sans attendre
    site.gardien = 'addEventListener("fetch", e => { if (e.request.mode === "navigate") e.respondWith(fetch("./")); });';
    const page = await site.ouvrir();
    await page.evaluate(() => navigator.serviceWorker.ready);
    site.gardien = '';
    await page.addInitScript(() => navigator.serviceWorker.addEventListener('controllerchange', () => { window.releve = true; }));
    await page.reload();
    await page.waitForFunction(() => window.releve);
    await page.evaluate(id => { location.hash = id; }, id);
    await affiche(page, id);
    await page.close();
    site.couper();
    await affiche(await site.ouvrir(`#${id}`), id);
  });

  test('en ligne, une nouvelle version arrive à l’ouverture suivante et garde les favoris', async t => {
    const site = await heberger();
    t.after(site.couper);
    const page = await site.ouvrir('#v2-255');
    await page.locator('#v2-255 .signet').click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    site.page = site.page.replace('<title>', '<title>Nouveau : ');
    await page.reload();
    await page.waitForFunction(async () => (await (await caches.match('./')).text()).includes('Nouveau : '));
    await page.reload();
    assert.match(await page.title(), /^Nouveau : /);
    assert.equal(await page.locator('#v2-255 .signet').getAttribute('aria-pressed'), 'true');
  });

  test('en ligne, le site s’installe sur l’écran d’accueil avec son nom et son icône', async t => {
    const site = await heberger();
    t.after(site.couper);
    const page = await site.ouvrir();
    const cdp = await site.contexte.newCDPSession(page);
    const { errors, data } = await cdp.send('Page.getAppManifest');
    assert.deepEqual(errors, []);
    const { name, icons: [icone], display, start_url } = JSON.parse(data);
    assert.deepEqual([name, display, new URL(start_url, page.url()).href], ['Le Coran et son tafsir', 'standalone', site.adresse]);
    const taille = src => page.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; }, src);
    assert.equal(await taille(icone.src), icone.sizes);
    // l'iPhone lit la sienne à part
    assert.equal(await page.locator('[rel=apple-touch-icon]').getAttribute('href').then(taille), icone.sizes);
  });
});
