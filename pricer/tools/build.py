"""Gera dist/ls-pricer.html: um arquivo único (abre com duplo clique, sem internet
exceto as fontes). Uso: python3 tools/build.py"""
import os, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
page = open(os.path.join(root, "index.html"), encoding="utf-8").read()
# Planilha (model.js, ~5,7 MB): os ITENS 02 a 10 são cópias do ITEM 01 com poucas diferenças. No arquivo final vão só
# as diferenças (o que muda, o que sai e, se a ordem das chaves mudar, a ordem), e um trecho pequeno remonta cada item
# ao abrir. O build confere, com o Node, que a planilha remontada é idêntica à original antes de gravar o arquivo.
import json
def compacta_modelo(js):
    i, k = js.index("{"), js.rindex("}")
    M = json.loads(js[i:k + 1])
    base = next((x for x in M["sheets"] if x.get("name") == "ITEM 01"), None)
    if base is None: return js
    sheets = []
    for sh in M["sheets"]:
        if not re.match(r"^ITEM (0[2-9]|10)$", sh.get("name", "")): sheets.append(sh); continue
        d = {"__de": "ITEM 01", "__dif": {}}
        for chave, v in sh.items():
            b = base.get(chave, None)
            if isinstance(v, dict) and isinstance(b, dict):
                st = {kk: vv for kk, vv in v.items() if kk not in b or b[kk] != vv}
                de = [kk for kk in b if kk not in v]
                esperado = [kk for kk in b if kk in v] + [kk for kk in v if kk not in b]
                x = {}
                if st: x["s"] = st
                if de: x["d"] = de
                if list(v.keys()) != esperado: x["o"] = list(v.keys())
                d["__dif"][chave] = x
            else:
                d["__dif"][chave] = {"v": v}
        for chave in base:
            if chave not in sh: d["__dif"][chave] = {"fora": 1}
        d["__ordem"] = list(sh.keys())
        sheets.append(d)
    C = dict(M); C["sheets"] = sheets
    expand = ("(function(M){var B=null;for(var i=0;i<M.sheets.length;i++)if(M.sheets[i].name==='ITEM 01')B=M.sheets[i];"
              "M.sheets=M.sheets.map(function(s){if(!s.__dif)return s;var o={};s.__ordem.forEach(function(c){var x=s.__dif[c]||{};"
              "if(x.fora)return;if('v' in x){o[c]=x.v;return;}var b=B[c],r={},ks;"
              "if(x.o)ks=x.o;else{ks=Object.keys(b).filter(function(k){return !(x.d&&x.d.indexOf(k)>=0);});"
              "if(x.s)Object.keys(x.s).forEach(function(k){if(!(k in b))ks.push(k);});}"
              "var dd=x.d?new Set(x.d):null;ks.forEach(function(k){if(x.s&&k in x.s)r[k]=x.s[k];else if(!(dd&&dd.has(k)))r[k]=JSON.parse(JSON.stringify(b[k]===undefined?null:b[k]));});"
              "o[c]=r;});return o;});return M;})")
    out = "window.PRICER_MODEL=" + expand + "(" + json.dumps(C, ensure_ascii=False, separators=(",", ":")) + ");\n"
    # confere: o modelo remontado precisa ser idêntico ao original (mesmos valores e mesma ordem)
    chk = ("const vm=require('vm');const fs=require('fs');const a=fs.readFileSync(process.argv[1],'utf8'),b=fs.readFileSync(process.argv[2],'utf8');"
           "const w1={window:{}},w2={window:{}};vm.runInNewContext(a,w1);vm.runInNewContext(b,w2);"
           "process.stdout.write(JSON.stringify(w1.window.PRICER_MODEL)===JSON.stringify(w2.window.PRICER_MODEL)?'IGUAL':'DIFERENTE');")
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        f1, f2 = os.path.join(td, "orig.js"), os.path.join(td, "comp.js")
        open(f1, "w", encoding="utf-8").write(js); open(f2, "w", encoding="utf-8").write(out)
        r = subprocess.run(["node", "-e", chk, f1, f2], capture_output=True, text=True, timeout=180)
    if r.stdout.strip() != "IGUAL":
        print("AVISO: planilha compacta não confere com a original (" + (r.stdout + r.stderr).strip()[:200] + "); vai a completa.")
        return js
    print("planilha: %d KB -> %d KB (itens 02 a 10 remontados ao abrir; conferida)" % (len(js.encode()) // 1024, len(out.encode()) // 1024))
    return out
import subprocess
def inline(m):
    src = m.group(1)
    js = open(os.path.join(root, src), encoding="utf-8").read()
    if src == "model.js" and os.environ.get("LSP_MODELO_COMPLETO") != "1": js = compacta_modelo(js)
    js = js.replace("</script", "<\\/script")
    return "<script>/* " + src + " */\n" + js + "\n</script>"
page = re.sub(r'<script src="([\w.-]+)"></script>', inline, page)
# carimbo da versão (Ajuda → Informações da versão): data da geração e o commit de origem, quando houver git
import datetime, subprocess
try: commit = subprocess.run(["git", "-C", root, "rev-parse", "--short", "HEAD"], capture_output=True, text=True, timeout=5).stdout.strip()
except Exception: commit = ""
page = page.replace("__LS_BUILD__", datetime.datetime.now().strftime("%d/%m/%Y %H:%M") + (" · commit " + commit if commit else ""))
import base64
page = re.sub(r'src="([\w.-]+\.png)"', lambda m: 'src="data:image/png;base64,' + base64.b64encode(open(os.path.join(root, m.group(1)), "rb").read()).decode() + '"', page)
head_end = page.index("</style>") + len("</style>")
out = ('<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n'
       '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
       + page[:head_end] + "\n</head>\n<body>\n" + page[head_end:] + "\n</body>\n</html>\n")
os.makedirs(os.path.join(root, "dist"), exist_ok=True)
tmp = os.path.join(root, "dist", ".ls-pricer.html.tmp")
open(tmp, "w", encoding="utf-8").write(out)
os.replace(tmp, os.path.join(root, "dist", "ls-pricer.html"))  # troca atômica: quem estiver lendo nunca pega o arquivo pela metade
print("dist/ls-pricer.html", len(out) // 1024, "KB")
