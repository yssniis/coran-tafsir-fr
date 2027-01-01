# Le Coran et son tafsir

Lire le Coran en arabe et en français, avec le tafsir de chaque verset dans une fiche à dérouler. Une fois ouvert, le site marche aussi sans connexion.

**Ouvrir le site : https://yssniis.github.io/coran-tafsir-fr/**

## Modifier le site

`modele.html` est la page ; `build.py` la remplit avec les textes de `data/` et vérifie les 6236 versets.
Les messages du jour du thème rose sont dans `voeux.txt` : un par ligne, dans l'ordre des jours.

```sh
python3 build.py       # fabrique coran.html (un seul fichier, lisible hors ligne) et en-ligne/index.html
node --test test.js    # les tests, avec Playwright
```

Le site publié est le contenu de `en-ligne/`, sur la branche `gh-pages` :

```sh
git worktree add ../site gh-pages
cp en-ligne/* ../site/ && git -C ../site commit -am "Nouvelle version" && git -C ../site push
```

## Sources

- Texte arabe, traduction de Muhammad Hamidullah (revue par le centre Rowwad) et tafsir Al-Mukhtasar : [QuranEnc.com](https://quranenc.com), reproduits sans modification. Les versions sont indiquées en bas du site.
- Texte de contrôle : [Tanzil Project](https://tanzil.net), CC BY 3.0. Noms des sourates : [alquran.cloud](https://alquran.cloud).
- Police arabe : KFGQPC HAFS, Complexe du Roi Fahd (Médine). Polices latines : Source Serif et Source Sans, SIL Open Font License.
- Images du livre et du billet : créées avec Higgsfield (`filet.webp`, qui découpe la lueur, est tiré du billet) ; la calligraphie est écrite avec la police ci-dessus.
- Livre « La Dissipation des ambiguïtés » : couverture des éditions Ibn Badis (`kachf.webp`, d'après une photo ; `kachf_or.webp` en isole l'or, pour le reflet). La brume, `brume.webp`, est créée avec Higgsfield.
