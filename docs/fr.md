# GlucoDataHandler

**PAS UN DISPOSITIF MÉDICAL.** Cette intégration est un confort pour la
maison. Ne vous en servez jamais pour décider d'un traitement ou d'une dose.
Ses valeurs peuvent être en retard, fausses ou manquer (Wi-Fi, téléphone,
redémarrage de Gladys…). Les alarmes de CamAPS FX, de votre pompe ou de votre
capteur restent la référence.

Intégration non officielle, sans lien avec GlucoDataHandler, CamAPS FX ou
les fabricants de capteurs.

[GlucoDataHandler](https://github.com/pachi81/GlucoDataHandler) est une app
Android gratuite qui récupère la glycémie de nombreuses sources, dont la
notification de **CamAPS FX**. Cette intégration amène cette glycémie dans
Gladys, sans compte cloud supplémentaire.

## Ce que vous obtenez

Un appareil **Glycémie** avec :

| Fonctionnalité     | Valeur                                               |
| ------------------ | ---------------------------------------------------- |
| Glycémie (mg/dL)   | la dernière valeur, avec historique                  |
| Variation          | l'écart en mg/dL sur 5 minutes                       |
| Tendance           | texte avec flèche (« ↗ hausse lente »)               |
| Tendance (-3 à +3) | -3 chute rapide, 0 stable, +3 hausse rapide          |
| Niveau (-2 à +2)   | -2 très bas, -1 bas, 0 normal, +1 haut, +2 très haut |
| Données perdues    | 1 si aucune valeur depuis le délai choisi (15 min)   |

Et un déclencheur de scène **« Le niveau de glycémie a changé »**, filtrable
par niveau (très bas, bas, normal, haut, très haut, données perdues). Il ne
se déclenche qu'au changement de niveau, pas à chaque valeur. Dans la scène,
`glucose`, `trend`, `level` et `previous_level` sont disponibles comme
variables.

## Deux façons de recevoir la glycémie

Vous pouvez utiliser l'une, l'autre, ou les deux en même temps (les valeurs en
double sont ignorées).

### Mode local (sans Gladys Plus)

Gladys interroge GlucoDataHandler chaque minute sur le Wi-Fi de la maison.
Rien ne passe par Internet. Quand vous n'êtes pas chez vous, il n'y a pas de
valeur (et « Données perdues » passe à 1 après le délai choisi).

Dans **GlucoDataHandler** :

1. Menu ⋮ → **Paramètres** → **Transférer les valeurs** → **Serveur web
   local**.
2. Activez **Serveur web local**.
3. Activez **Ouvrir le serveur web** (sinon seul le téléphone peut le lire).
4. Conseillé : réglez un **secret d'API**.

Le serveur utilise le port 17580 : il ne peut être activé que dans une seule
app du téléphone (pas en même temps dans xDrip+ ou Juggluco).

Dans votre **box** : donnez une adresse IP fixe au téléphone (bail DHCP
statique).

Dans **Gladys**, Intégrations → GlucoDataHandler → Configuration :

1. **Adresse du téléphone** : son IP, par exemple `192.168.1.42`.
2. **Secret API** : le même que dans GlucoDataHandler.
3. Enregistrez, puis cliquez **Tester la connexion locale**.

### Mode Gladys Plus (partout)

GlucoDataHandler envoie chaque nouvelle valeur à Gladys par Internet, via
Gladys Plus, même loin de chez vous.

1. Dans Gladys, Intégrations → GlucoDataHandler → Configuration, bloc
   **Webhooks Gladys Plus** : collez votre clé Open API Gladys Plus
   (Paramètres → Open API) et enregistrez.
2. Cliquez **Afficher l'adresse d'envoi Gladys Plus** et copiez l'adresse.
   Elle se termine par `?gdh=` : gardez cette fin, elle est nécessaire.
3. Dans **GlucoDataHandler** : menu ⋮ → **Paramètres** → **Transférer les
   valeurs** → **Téléversement Nightscout**. Activez-le, collez l'adresse
   dans l'URL et laissez le secret vide.

Gardez cette adresse secrète : quiconque la connaît peut envoyer des valeurs
à votre Gladys.

## Ajouter l'appareil

Intégrations → GlucoDataHandler → **Découverte**, puis **Ajouter** sur
l'appareil Glycémie. Placez-le dans une pièce et ajoutez ses valeurs à votre
tableau de bord.

## Exemples de scènes

- Déclencheur « Le niveau de glycémie a changé », niveau **Très bas** →
  allumer une lampe en rouge et envoyer un message
  « Glycémie {{triggerEvent.data.glucose}} mg/dL ».
- Déclencheur « Le niveau de glycémie a changé », niveau **Données perdues**
  la nuit → envoyer un message.

## Dépannage

- **Tester la connexion locale échoue** : vérifiez que le téléphone est sur le
  même Wi-Fi que Gladys, que l'option « Ouvrir le serveur web » est activée, et que
  l'IP n'a pas changé. Certains téléphones coupent les apps en arrière-plan :
  désactivez l'optimisation de batterie pour GlucoDataHandler.
- **Aucune valeur par Gladys Plus** : vérifiez que l'adresse collée se termine
  bien par `?gdh=` et que le téléversement Nightscout est activé dans GlucoDataHandler.
- **Unités** : les valeurs sont toujours en mg/dL (les seuils aussi).
