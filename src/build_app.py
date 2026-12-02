"""Gera as duas versões do app a partir de app.html:
  python build_app.py claude <saida.html>   -> Artifact do claude.ai (unidades/feriados embutidos)
  python build_app.py site                  -> ../docs/index.html (GitHub Pages + Supabase)
A versão site lê ../config.json: {"url": "...supabase.co", "key": "<chave pública anon>", "slack": false}
"""
import json, sys, os, re, subprocess
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
GER = os.path.join(os.path.dirname(RAIZ), "gerador")
rd = lambda n: open(os.path.join(AQUI, n), encoding="utf-8").read()

alvo = sys.argv[1]
s = rd("app.html")
if alvo == "claude":
    saida = sys.argv[2]
    js = json.load(open(os.path.join(GER, "eventos.json"), encoding="utf-8"))
    s = s.replace("__STATIC__", json.dumps({"un": js["un"], "fer": js["fer"]}, ensure_ascii=False))
    s = s.replace("/*__BACKEND__*/", rd("backend-claude.js"))
else:
    saida = os.path.join(RAIZ, "docs", "index.html")
    cfg = json.load(open(os.path.join(RAIZ, "config.json"), encoding="utf-8"))
    be = rd("backend-supabase.js").replace("__SUPA_URL__", cfg["url"]).replace("__SUPA_KEY__", cfg["key"]).replace("__SLACK__", "true" if cfg.get("slack") else "false")
    be += chr(10) + rd("pwa.js")
    s = s.replace("const STATIC = __STATIC__;", "let STATIC = {un:{},fer:{}};")
    s = s.replace("/*__BACKEND__*/", be)
    s = s.replace("<title>Cronograma GQ 2027</title>", rd("site-head.html"), 1)
    s = s.replace('<div class="wrap">', rd("site-body.html") + '\n<div class="wrap" id="app" hidden>', 1)
    s = s.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', "")
    s = "<!doctype html>\n<html lang=\"pt-BR\">\n" + s + "\n</body>\n</html>\n"
os.makedirs(os.path.dirname(os.path.abspath(saida)), exist_ok=True)
open(saida, "w", encoding="utf-8", newline="\n").write(s)
scripts = re.findall(r"<script>(.*?)</script>", s, re.S)
chk = os.path.join(os.environ.get("TEMP", AQUI), "gq27_chk.js")
open(chk, "w", encoding="utf-8").write("\n;\n".join(scripts))
r = subprocess.run(["node", "--check", chk], capture_output=True, text=True)
print(f"{saida}: {len(s)//1024} KB, sintaxe {'OK' if r.returncode == 0 else 'ERRO'}")
if r.returncode:
    print(r.stderr[:2000]); sys.exit(1)
