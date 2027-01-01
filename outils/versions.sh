# Chaque fichier porte l'empreinte de son contenu : le navigateur ne garde jamais une ancienne version.
cd /tmp/web/pages && python3 - <<'P'
import re,hashlib
s=open('index.html').read()
s=re.sub(r'((?:src|href)=")([\w-]+\.(?:js|css))(?:\?v=\w+)?"',lambda m:f'{m[1]}{m[2]}?v={hashlib.sha1(open(m[2],"rb").read()).hexdigest()[:8]}"',s)
open('index.html','w').write(s)
P
