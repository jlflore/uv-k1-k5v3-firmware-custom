# Une seule signature pour le téléphone et GitHub

Android n'installe un APK par-dessus un autre que s'ils ont la même signature. La clé commune est **celle de Code on the Go**
sur le téléphone (`~/.android/debug.keystore`) : l'appli compilée sur le téléphone garde donc sa signature, sans désinstallation.

## Mise en place, une seule fois
Dans le terminal de Code on the Go :

1. Coller cette ligne (aucun projet à ouvrir), puis Entrée. Elle écrit `Téléchargements/CLE_APK.txt` :

       (printf android:; base64 ~/.android/debug.keystore | tr -d '\n') > /sdcard/Download/CLE_APK.txt && echo OK

2. GitHub › Settings › Secrets and variables › Actions › New repository secret, nom **CLE_APK**, valeur : tout le contenu du fichier.
3. Ranger une copie de ce fichier dans un gestionnaire de mots de passe, puis le supprimer du téléphone.
4. Après la première publication, mettre l'empreinte affichée par GitHub dans `signature-commune.txt` : toute compilation
   signée autrement est alors arrêtée.

Le contenu de CLE_APK.txt est un secret : jamais dans le dépôt, un message ou une conversation.

## Règles
- Sans le secret, GitHub compile et teste mais **ne publie aucun APK**.
- Android refuse de revenir à un numéro de version plus petit (`versionCode`). On alterne librement à version égale ou plus récente.
- Code on the Go réinstallé ou données effacées : `sh outils/cle-commune.sh restaurer` avant de compiler.
- L'appli montre le début de sa signature dans les Préférences, à côté de sa version.
