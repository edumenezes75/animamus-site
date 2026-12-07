#!/usr/bin/env python3
"""Gera o pacote estático para o cPanel com o conteúdo atual do painel embutido.
Uso: python3 tools/build-cpanel.py  ->  deploy/animamus-site.zip"""
import json,os,shutil,subprocess,urllib.request,zipfile
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
c=urllib.request.urlopen('https://animamus.vercel.app/api/content?fresh=1').read().decode()
snap=json.dumps(json.loads(c),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
out=os.path.join(R,'deploy','build');shutil.rmtree(out,ignore_errors=True);os.makedirs(out)
for f in ['index.html','og.jpg','apple-touch-icon.png','robots.txt','sitemap.xml','.htaccess']:shutil.copy(os.path.join(R,f),out)
for d in ['en','cases','painel']:shutil.copytree(os.path.join(R,d),os.path.join(out,d))
shutil.copytree(os.path.join(R,'filmes','posters'),os.path.join(out,'filmes','posters'))
for f in ['index.html','en/index.html']:
  p=os.path.join(out,f);s=open(p,encoding='utf-8').read();assert '/*SNAP*/null/*/SNAP*/' in s
  open(p,'w',encoding='utf-8').write(s.replace('/*SNAP*/null/*/SNAP*/','/*SNAP*/'+snap+'/*/SNAP*/'))
z=os.path.join(R,'deploy','animamus-site.zip')
with zipfile.ZipFile(z,'w',zipfile.ZIP_DEFLATED) as zf:
  for root,_,files in os.walk(out):
    for f in files:full=os.path.join(root,f);zf.write(full,os.path.relpath(full,out))
shutil.rmtree(out);print('ok',z,os.path.getsize(z))
