"""Injeta tema3d.css + futuro.css no app.html (entre o marcador e a regra de animação),
trocando __SVG_PADRAO__ e __SVG_DESTAQUE__ pelas ilustrações em svg/ (embutidas, sem arquivos extras)."""
import re, urllib.parse

def uri(nome):
    t = open("svg/" + nome, encoding="utf-8").read()
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"\s+", " ", t).strip()
    return "data:image/svg+xml," + urllib.parse.quote(t, safe=" =:/,;.-_()'")

css = open("tema3d.css", encoding="utf-8").read() + "\n" + open("futuro.css", encoding="utf-8").read() + "\n" + open("enxuto.css", encoding="utf-8").read() + "\n" + open("claro.css", encoding="utf-8").read()
css = css.replace("__SVG_PADRAO__", uri("padrao.svg")).replace("__SVG_DESTAQUE__", uri("destaque.svg")).replace("__SVG_MINIMAL__", uri("minimal.svg"))

p = "app.html"
s = open(p, encoding="utf-8").read()
mark = "/*__TEMA3D__*/"
fim = "@media (prefers-reduced-motion:no-preference){.view{animation"
i = s.index(mark); j = s.index(fim)
s = s[:i] + mark + "\n" + css + "\n" + s[j:]
open(p, "w", encoding="utf-8").write(s)
print("tema aplicado;", "marcadores restantes:", s.count("__SVG_"))
