"""
Prints a readable outline of the design files: headings, wording, form
fields, links and the logic behind each interactive screen, without the
inline styles.

    python3 -I scripts/design-outline.py design /tmp/outline

writes one .txt per design file into the second folder.
"""
import re, sys, os, html
from html.parser import HTMLParser

SRC = sys.argv[1]; OUT = sys.argv[2]
KEEP_ATTRS = ('href','placeholder','type','value','alt','aria-label','name','for','id','role','title','checked','disabled','aria-pressed','aria-checked','each','as','test','items','if','of','in','when','src','data-screen-label','open')
BLOCK = {'div','section','p','h1','h2','h3','h4','h5','li','ul','ol','tr','table','thead','tbody','header','footer','main','nav','aside','fieldset','legend','label','form','details','summary','figure','figcaption','blockquote','article','option','select','textarea','button','br','hr','td','th','sc-for','sc-if','dl','dt','dd'}

class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out=[]; self.skip=0; self.line=''
    def flush(self):
        t=re.sub(r'\s+',' ',self.line).strip()
        if t: self.out.append(t)
        self.line=''
    def handle_comment(self,data):
        self.flush(); self.out.append('\n<!--'+data.strip()+'-->')
    def handle_starttag(self,tag,attrs):
        if tag in ('style','svg','script','helmet'): self.skip+=1; return
        if self.skip: return
        a=dict(attrs)
        if tag in BLOCK: self.flush()
        bits=[]
        for k in KEEP_ATTRS:
            if k in a and a[k] not in (None,''):
                v=a[k]
                if k=='src' and tag!='img' and tag!='iframe' and tag!='video': continue
                bits.append(f'{k}="{v}"')
        # sc-* directives: keep all attrs
        if tag.startswith('sc-'):
            bits=[f'{k}="{v}"' for k,v in attrs]
        # event handlers / bindings with mustache in other attrs
        for k,v in attrs:
            if v and '{{' in v and k not in KEEP_ATTRS and k!='style' and not tag.startswith('sc-'):
                bits.append(f'{k}="{v}"')
            if k=='style' and v and '{{' in v:
                ms=re.findall(r'([\w-]+)\s*:\s*[^;]*\{\{[^}]*\}\}[^;]*', v)
                if ms: bits.append('style~'+','.join(sorted(set(ms))))
        if tag in ('h1','h2','h3','h4','h5'): self.line+=f'[{tag.upper()}] '
        elif tag in ('a',): self.line+=' <a '+' '.join(bits)+'>'
        elif tag in ('input','select','textarea','button','img','option','label','sc-for','sc-if','iframe','video','th','details','summary','legend','fieldset','table','tr'):
            self.line+=f' <{tag}'+(' '+' '.join(bits) if bits else '')+'>'
        elif bits and any(b.startswith(('role','id','data-screen','aria-label')) or '{{' in b for b in bits):
            self.line+=f' <{tag} '+' '.join(bits)+'>'
    def handle_endtag(self,tag):
        if tag in ('style','svg','script','helmet'): self.skip=max(0,self.skip-1); return
        if self.skip: return
        if tag=='a': self.line+='</a> '
        if tag in ('button','select','label','sc-for','sc-if','th','td','summary','details','fieldset','table'): self.line+=f'</{tag}> '
        if tag in BLOCK: self.flush()
    def handle_data(self,d):
        if self.skip: return
        self.line+=d

for f in sorted(os.listdir(SRC)):
    if not f.endswith('.dc.html'): continue
    s=open(os.path.join(SRC,f),encoding='utf-8').read()
    i=s.find('<script type="text/x-dc"')
    body=s[:i] if i>0 else s
    script=s[i:] if i>0 else ''
    j=body.find('<x-dc>')
    body=body[j:] if j>0 else body
    title=re.search(r'<title>(.*?)</title>',s,re.S)
    p=P(); p.feed(body); p.flush()
    script=re.sub(r'</script>\s*</body>\s*</html>\s*$','',script).strip()
    with open(os.path.join(OUT,f.replace('.dc.html','.txt')),'w',encoding='utf-8') as o:
        o.write(f'##### {f} — {title.group(1) if title else ""}\n')
        o.write('\n'.join(p.out))
        o.write('\n\n##### LOGIC\n'+script+'\n')
