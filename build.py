#!/usr/bin/env python3
"""Génère coran.html, un site d'un seul fichier lisible hors ligne, et coran-en-ligne.zip, le même à mettre en ligne.

Télécharge les textes (gardés dans data/ : vider ce dossier pour les mettre à jour),
les vérifie, puis remplit modele.html. Les textes sacrés et le tafsir sont reproduits tels quels.
"""
import base64, hashlib, html, io, json, math, re, shutil, subprocess, tempfile, time, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

ICI = Path(__file__).resolve().parent
SITE = 'https://yssniis.github.io/coran-tafsir-fr'
QURANENC = 'https://quranenc.com'
TRADUCTION, TAFSIR = 'french_hameedullah', 'french_mokhtasar'

# Nom | sens. L'ordre et l'orthographe sont contrôlés contre alquran.cloud plus bas.
SOURATES = [ligne.split('|') for ligne in """\
Al-Fâtiha|L’ouverture
Al-Baqara|La vache
Âl ‘Imrân|La famille d’Imran
An-Nisâ’|Les femmes
Al-Mâ’ida|La table servie
Al-An‘âm|Les bestiaux
Al-A‘râf|
Al-Anfâl|Le butin
At-Tawba|Le repentir
Yûnus|Jonas
Hûd|
Yûsuf|Joseph
Ar-Ra‘d|Le tonnerre
Ibrâhîm|Abraham
Al-Hijr|
An-Nahl|Les abeilles
Al-Isrâ’|Le voyage nocturne
Al-Kahf|La caverne
Maryam|Marie
Tâ-Hâ|
Al-Anbiyâ’|Les prophètes
Al-Hajj|Le pèlerinage
Al-Mu’minûn|Les croyants
An-Nûr|La lumière
Al-Furqân|Le discernement
Ash-Shu‘arâ’|Les poètes
An-Naml|Les fourmis
Al-Qasas|Le récit
Al-‘Ankabût|L’araignée
Ar-Rûm|Les Romains
Luqmân|
As-Sajda|La prosternation
Al-Ahzâb|Les coalisés
Saba’|
Fâtir|Le Créateur
Yâ-Sîn|
As-Sâffât|Les rangés
Sâd|
Az-Zumar|Les groupes
Ghâfir|Le Pardonneur
Fussilat|Les versets détaillés
Ash-Shûrâ|La consultation
Az-Zukhruf|L’ornement
Ad-Dukhân|La fumée
Al-Jâthiya|L’agenouillée
Al-Ahqâf|
Muhammad|
Al-Fath|La victoire éclatante
Al-Hujurât|Les appartements
Qâf|
Adh-Dhâriyât|Qui éparpillent
At-Tûr|Le mont
An-Najm|L’étoile
Al-Qamar|La lune
Ar-Rahmân|Le Tout Miséricordieux
Al-Wâqi‘a|L’inévitable
Al-Hadîd|Le fer
Al-Mujâdala|La discussion
Al-Hashr|L’exode
Al-Mumtahana|L’éprouvée
As-Saff|Le rang
Al-Jumu‘a|Le vendredi
Al-Munâfiqûn|Les hypocrites
At-Taghâbun|La grande perte
At-Talâq|Le divorce
At-Tahrîm|L’interdiction
Al-Mulk|La royauté
Al-Qalam|La plume
Al-Hâqqa|L’inéluctable
Al-Ma‘ârij|Les voies d’ascension
Nûh|Noé
Al-Jinn|Les djinns
Al-Muzzammil|L’enveloppé
Al-Muddaththir|Le revêtu d’un manteau
Al-Qiyâma|La résurrection
Al-Insân|L’homme
Al-Mursalât|Les envoyés
An-Naba’|La nouvelle
An-Nâzi‘ât|Ceux qui arrachent
‘Abasa|Il s’est renfrogné
At-Takwîr|L’obscurcissement
Al-Infitâr|La rupture
Al-Mutaffifîn|Les fraudeurs
Al-Inshiqâq|La déchirure
Al-Burûj|Les constellations
At-Târiq|L’astre nocturne
Al-A‘lâ|Le Très-Haut
Al-Ghâshiya|L’enveloppante
Al-Fajr|L’aube
Al-Balad|La cité
Ash-Shams|Le soleil
Al-Layl|La nuit
Ad-Duhâ|Le jour montant
Ash-Sharh|L’ouverture de la poitrine
At-Tîn|Le figuier
Al-‘Alaq|L’adhérence
Al-Qadr|La destinée
Al-Bayyina|La preuve
Az-Zalzala|La secousse
Al-‘Âdiyât|Les coursiers
Al-Qâri‘a|Le fracas
At-Takâthur|La course aux richesses
Al-‘Asr|Le temps
Al-Humaza|Les calomniateurs
Al-Fîl|L’éléphant
Quraysh|
Al-Mâ‘ûn|L’ustensile
Al-Kawthar|L’abondance
Al-Kâfirûn|Les mécréants
An-Nasr|Le secours
Al-Masad|Les fibres
Al-Ikhlâs|Le monothéisme pur
Al-Falaq|L’aube naissante
An-Nâs|Les hommes""".splitlines()]


def lire(url, nom):
    """Contenu de l'url, gardé dans data/."""
    fichier = ICI / 'data' / nom
    if not fichier.exists():
        requete = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(requete, timeout=60) as reponse:
            contenu = reponse.read()
        fichier.parent.mkdir(parents=True, exist_ok=True)
        fichier.write_bytes(contenu)
    return fichier.read_bytes()


def edition(cle):
    """[sourate][verset] -> {arabic_text, translation, footnotes}, et la version publiée."""
    def sourate(n):
        return json.loads(lire(f'{QURANENC}/api/v1/translation/sura/{cle}/{n}', f'{cle}/{n}.json'))['result']
    with ThreadPoolExecutor(6) as fils:
        textes = list(fils.map(sourate, range(1, 115)))
    page = lire(f'{QURANENC}/en/browse/{cle}', f'{cle}/page.html').decode()
    version, date = re.search(r'"version":"([\d.]+)","dateModified":"([\d-]+)"', page).groups()
    return textes, f'version {version} du {date_fr(date)}'


def date_fr(iso):
    annee, mois, jour = map(int, iso.split('-'))
    noms = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split()
    return f'{"1er" if jour == 1 else jour} {noms[mois - 1]} {annee}'


def lettres_arabes(texte):
    """Squelette consonantique : compare deux graphies du même verset, voyelles et signes de lecture à part."""
    texte = ''.join(c for c in unicodedata.normalize('NFD', texte) if unicodedata.category(c) == 'Lo')
    return texte.translate({ord('ٱ'): 'ا', ord('ى'): 'ي', ord('ء'): None})


def consonnes(nom):
    """« Al-Layl » et « Al-Lail » donnent la même clé."""
    nom = re.sub(r'[^a-z]', '', unicodedata.normalize('NFD', nom).lower())
    return re.sub(r'(.)\1+', r'\1', re.sub(r'[aeiouyw]', '', nom)).rstrip('h')


def verifier(traduction, tafsir, infos):
    """Refuse de générer un Coran incomplet, altéré ou mal étiqueté."""
    tanzil = {}
    for ligne in lire(f'https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true',
                      'tanzil.txt').decode().splitlines():
        if re.match(r'\d+\|\d+\|', ligne):
            s, v, texte = ligne.split('|')
            tanzil[int(s), int(v)] = lettres_arabes(texte)
    assert len(tanzil) == 6236
    basmala = tanzil[1, 1]
    for s, (versets, commentaires, info, (nom, _)) in enumerate(zip(traduction, tafsir, infos, SOURATES, strict=True), 1):
        assert consonnes(nom) == consonnes(info['englishName']), (s, nom, info['englishName'])
        assert len(versets) == len(commentaires) == info['numberOfAyahs'], s
        for v, (a, b) in enumerate(zip(versets, commentaires), 1):
            assert (a['sura'], a['aya']) == (b['sura'], b['aya']) == (str(s), str(v)), (s, v)
            assert a['arabic_text'] == b['arabic_text'], (s, v)
            assert a['translation'].strip() and b['translation'].strip(), (s, v)
            attendu = tanzil[s, v]
            if v == 1 and s not in (1, 9):  # Tanzil colle la basmala au premier verset
                attendu = attendu.removeprefix(basmala)
            assert lettres_arabes(a['arabic_text']) == attendu, (s, v)


def texte(brut):
    """Texte source échappé ; seul le <br /> des notes est une vraie balise."""
    return html.escape(brut.strip(), quote=False).replace('&lt;br /&gt;', '<br>')


def verset(s, v, trad, commentaire):
    numero = str(v).translate(str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩'))
    francais = re.sub(r'\[\d+\]', r'<sup>\g<0></sup>', texte(trad['translation']))
    notes = f'<p class="notes">{texte(trad["footnotes"])}</p>' if trad['footnotes'] else ''
    return f'''<article id="v{s}-{v}">
<span class="num">{v}</span>
<p class="ar" lang="ar" dir="rtl">{texte(trad['arabic_text'])}\u00a0<span>{numero}</span></p>
<p class="fr">{francais}</p>
<details><summary>Tafsir du verset {v}</summary><p class="tafsir">{texte(commentaire['translation'])}</p>{notes}</details>
</article>'''


def nom_arabe(info):
    return info['name'].split(' ', 1)[1]  # sans le mot « sourate »


def voisine(n, rel, mot):
    if not 1 <= n <= 114:
        return ''
    return f'<a rel="{rel}" href="#s{n}"><span>{mot}<b>{SOURATES[n - 1][0]}</b></span></a>'


def sourate(s, trad, tafsir, info, basmala):
    nom, sens = SOURATES[s - 1]
    total = len(trad)
    lieu = 'La\u00a0Mecque' if info['revelationType'] == 'Meccan' else 'Médine'
    bouton = grille = ''
    if total > 10:
        bouton = f'<button popovertarget="aller-{s}">Versets</button>'
        liens = ''.join(f'<a href="#v{s}-{v}">{v}</a>' for v in range(1, total + 1))
        grille = f'<div id="aller-{s}" class="aller" popover><b>{nom}, aller au verset</b><p>{liens}</p></div>'
    return f'''<section id="s{s}" aria-labelledby="t{s}">
<p class="barre"><a href="#sourates">Sourates</a><b>{nom}</b>{bouton}</p>
<header class="niche">
<svg class="arche" aria-hidden="true"><use href="#arche"/></svg>
<h2 id="t{s}"><span class="ar" lang="ar" dir="rtl"><small>سُورَةُ</small> {nom_arabe(info)}</span> {nom}</h2>
{f'<p class="sens">{sens}</p>' if sens else ''}
<p>Sourate {s}, {total} versets, révélée à\u00a0{lieu}</p>
</header>
<div class="feuille">
{'' if s in (1, 9) else f'<p class="ar basmala" lang="ar" dir="rtl">{basmala}</p>'}
{chr(10).join(verset(s, v, *paire) for v, paire in enumerate(zip(trad, tafsir), 1))}
<p class="suite">{voisine(s + 1, 'next', 'Sourate suivante')}{voisine(s - 1, 'prev', 'Sourate précédente')}</p>
</div>
{grille}
</section>'''


def cours(pdf):
    """« 1 Titre.pdf » -> sa ligne dans la liste et son lecteur, une image par page : un PDF inséré ne montre que la première sur iPhone."""
    # shortcut: une page dense pèse environ 200 Ko, et un cours ouvert se charge en entier ; à revoir s'il dépasse 100 pages
    numero, _, titre = html.escape(pdf.stem).partition(' ')
    # Un PDF corrigé change de dossier : aucun appareil n'en garde l'ancienne version
    dossier = ICI / 'en-ligne' / 'cours' / hashlib.sha1(pdf.read_bytes()).hexdigest()[:8]
    if not (dossier / '1.webp').exists():  # faite en dernier : si elle est là, toutes les autres aussi
        dossier.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as brut:
            subprocess.run(['pdftoppm', '-scale-to-x', '1900', '-scale-to-y', '-1', pdf, f'{brut}/page'], check=True)
            brutes = sorted(Path(brut).iterdir())
            # Sur un téléphone, les marges blanches rapetissent le texte : il en reste 70 px, la même coupe pour toutes les pages, et jamais plus d'un tiers de la largeur
            cadres = [ImageOps.invert(Image.open(page)).getbbox() or (1900, 0, 0, 0) for page in brutes]
            marge = max(0, min(400, *(min(gauche, 1900 - droite) for gauche, _, droite, _ in cadres)) - 70)
            for n in range(len(brutes), 0, -1):
                page = Image.open(brutes[n - 1])
                page.crop((marge, 0, 1900 - marge, page.height)).save(dossier / f'{n}.webp', quality=60, method=6)
    images = [Image.open(dossier / f'{n}.webp') for n in range(1, len(list(dossier.glob('*.webp'))) + 1)]
    pages = f'{len(images)}\u00a0page{"s" if len(images) > 1 else ""}'
    adresse = f'cours/{dossier.name}'
    apercu, octets = images[0].copy(), io.BytesIO()
    apercu.thumbnail((240, 480))
    apercu.save(octets, 'WEBP', quality=70)
    ligne = (f'<li><a href="#cours-{numero}"><img src="data:image/webp;base64,{base64.b64encode(octets.getvalue()).decode()}" alt="" width="{apercu.width}" height="{apercu.height}">'
             f'<span><b>Cours {numero}</b><small>{f"{titre}<br>" if titre else ""}{pages}</small></span></a></li>')
    # Une image ne se lit pas à voix haute : sa description porte le texte de la page, sans l'arabe, que l'extraction mélange
    textes = subprocess.run(['pdftotext', pdf, '-'], check=True, capture_output=True, text=True).stdout.split('\f')
    textes = [html.escape(' '.join(re.sub('[\u0600-\u08ff\u200e\u200f\u202a-\u202e\ufb50-\ufefc]', ' ', texte).split())) for texte in textes]
    lignes = '\n'.join(f'<img src="{adresse}/{n}.webp" alt="Page {n} sur {len(images)}. {texte}" width="{i.width}" height="{i.height}" loading="lazy">' for n, (i, texte) in enumerate(zip(images, textes), 1))
    return ligne, f'''<section id="cours-{numero}" class="cours" aria-labelledby="titre-cours-{numero}">
<header class="barre"><a href="#cours">Les cours</a><h2 id="titre-cours-{numero}">Cours {numero}</h2></header>
<div class="feuille">
<p role="status"></p>
{lignes}
</div>
</section>'''


def etoile(rayon, centre):
    """Étoile à huit branches (deux carrés croisés)."""
    creux = rayon * math.cos(math.pi / 4) / math.cos(math.pi / 8)
    points = ((creux if k % 2 else rayon, math.pi * k / 8) for k in range(16))
    return 'M' + 'L'.join(f'{centre + r * math.cos(a):.1f} {centre + r * math.sin(a):.1f}' for r, a in points) + 'Z'


def police(url, nom, famille, graisse='400', plage='U+0-10FFFF'):
    donnees = base64.b64encode(lire(url, nom)).decode()
    return (f'@font-face{{font-family:"{famille}";font-weight:{graisse};unicode-range:{plage};'
            f'src:url(data:font/{nom.split(".")[1]};base64,{donnees})}}')


EN_LIGNE = '''</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icone.png">
<script>
addEventListener('load', () => {
  navigator.serviceWorker?.register('sw.js');
  // Ouvert depuis l'écran d'accueil, le navigateur accepte de ne jamais effacer les favoris pour faire de la place
  if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.();
});
</script>'''


def main():
    traduction, version_trad = edition(TRADUCTION)
    tafsir, version_tafsir = edition(TAFSIR)
    infos = json.loads(lire('https://api.alquran.cloud/v1/surah', 'sourates.json'))['data']
    verifier(traduction, tafsir, infos)
    infos[0]['name'] = 'سُورَةُ الفَاتِحَةِ'  # même graphie que les 113 autres

    index = '\n'.join(
        f'<li><a href="#s{s}"><span class="num">{s}</span><b>{nom}</b>'
        f'<small>{f"{sens}, " if sens else ""}{info["numberOfAyahs"]}\u00a0versets</small>'
        f'<span class="ar" lang="ar" dir="rtl">{nom_arabe(info)}</span></a></li>'
        for s, ((nom, sens), info) in enumerate(zip(SOURATES, infos), 1))
    google = 'https://fonts.gstatic.com/s'
    latin, etendu = 'U+0-FF,U+131,U+152-153,U+2000-206F', 'U+100-130,U+132-151,U+154-2BA,U+2BD-2D7,U+1E00-1EFF'
    polices = '\n'.join((
        # licence KFGQPC : la police se redistribue librement mais sans modification, d'où le TTF d'origine
        police('https://static-cdn.tarteel.ai/qul/fonts/UthmanicHafs_V22.ttf', 'hafs.ttf', 'Hafs'),
        police(f'{google}/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gb8tc.woff2', 'serif.woff2', 'Source Serif', '400 700', latin),
        police(f'{google}/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gV8tenXg.woff2', 'serif-etendu.woff2', 'Source Serif', '400 700', etendu),
        police(f'{google}/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3w8aZQ.woff2', 'sans.woff2', 'Source Sans', '400 700', latin),
    ))
    date = ICI / 'data' / 'date.txt'  # le jour du téléchargement, effacé avec le reste quand on vide data/
    if not date.exists():
        date.write_text(time.strftime('%Y-%m-%d'))
    lecons = [cours(pdf) for pdf in sorted((ICI / 'cours').glob('*.pdf'), key=lambda f: int(f.stem.split()[0]))]
    champs = {
        'cours': '\n'.join(ligne for ligne, _ in lecons),
        'lecteurs': '\n'.join(lecteur for _, lecteur in lecons),
        'polices': polices,
        **{nom: 'data:image/webp;base64,' + base64.b64encode((ICI / f'{nom}.webp').read_bytes()).decode() for nom in ('cuir', 'dorure', 'billet', 'filet', 'kachf', 'kachf_or', 'brume', 'mur')},
        'voeux': json.dumps((ICI / 'voeux.txt').read_text().splitlines(), ensure_ascii=False),
        'etoile': etoile(20.5, 22),
        'girih': etoile(48, 48),
        'index': index,
        'sourates': '\n'.join(sourate(s, *quatre, texte(traduction[0][0]['arabic_text']))
                              for s, quatre in enumerate(zip(traduction, tafsir, infos), 1)),
        'version_traduction': version_trad,
        'version_tafsir': version_tafsir,
        'date': date_fr(date.read_text()),
    }
    page = re.sub(r'\{\{(\w+)\}\}', lambda m: champs[m[1]], (ICI / 'modele.html').read_text())
    for dossier in (ICI / 'en-ligne' / 'cours').glob('*'):  # d'un cours retiré ou remplacé
        if f'"cours/{dossier.name}/' not in page:
            shutil.rmtree(dossier)
    # Ouvert seul, sans ses dossiers, il va chercher les pages des cours sur le site
    (ICI / 'coran.html').write_text(page.replace('"cours/', f'"{SITE}/cours/'))
    # La même page à mettre en ligne : ouverte depuis un lien, un téléphone la garde avec ses favoris
    (ICI / 'en-ligne' / 'index.html').write_text(page.replace('</title>', EN_LIGNE, 1))
    shutil.make_archive(str(ICI / 'coran-en-ligne'), 'zip', ICI / 'en-ligne')
    print(f'coran.html : {len(page.encode()) / 1e6:.1f} Mo, 114 sourates, {sum(map(len, traduction))} versets vérifiés, {len(lecons)} cours')


if __name__ == '__main__':
    main()
