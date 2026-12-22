"""Local read-only IMAP feature collector. Python 3.9+; no external packages."""
import sys; sys.dont_write_bytecode=True   # __pycache__가 생기면 Chrome이 확장 폴더를 거부함
import email, imaplib, json, re, getpass
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from collections import Counter
from datetime import datetime, timezone, timedelta
import subprocess, time, unicodedata

OUT=Path(__file__).with_name('DaumSpamCleaner_IMAP_body_features.json')
# ai.js의 단어 목록과 같아야 함 (test_imap.py가 확인)
TERMS={
 'spam':['unsubscribe','opt out','limited time','special offer','exclusive offer','click here','claim now','act now','free gift','discount','promotion','dear dr','dear professor','submit your manuscript','call for papers','editorial board','special issue','invitation to publish','publish your','conference invitation','speaker invitation','manuscript submission','open access','article processing charge','wire transfer','password','verify your account','account suspended','立即','무료','특가','할인','한정','당첨','수신거부','투고','논문 제출','초청','편집위원','특별호','학술대회','비밀번호 확인','계정 확인','결제'],
 'phish':['verify your account','password reset','account suspended','unusual activity','confirm your identity','payment failed','invoice overdue','security alert','login immediately','비밀번호 확인','계정 정지','본인 인증','결제 오류','보안 경고'],
 'academic':['submit your manuscript','call for papers','editorial board','special issue','invitation to publish','publish your research','guest editor','speaker invitation','conference invitation','논문 투고','원고 제출','편집위원','특별호','학술대회 초청','발표 초청'],
 'advertising':['special offer','limited time','discount','sale','free gift','buy now','shop now','promotion','unsubscribe','특가','할인','무료 증정','구매하기','이벤트','광고']}
class TextHTML(HTMLParser):
 def __init__(self): super().__init__(); self.parts=[]; self.hidden=0
 def handle_starttag(self,tag,attrs):
  if tag in ('script','style'): self.hidden+=1
 def handle_endtag(self,tag):
  if tag in ('script','style') and self.hidden: self.hidden-=1
 def handle_data(self,data):
  if not self.hidden: self.parts.append(data)
def features(body,html=''):
 text=re.sub(r'[\u200b-\u200f\ufeff]','',unicodedata.normalize('NFKC',re.sub(r'https?://\S+',' ',body[:120000],flags=re.I).lower())); text=' '.join(text.split())
 tokens=Counter(t for t in re.findall(r'[a-z0-9가-힣]{2,}',text) if len(t)<=40)
 urls=re.findall(r'https?://[^\s\"\'<>]+',html or body,re.I)[:100]; domains=[]
 for u in urls:
  try:
   d=(urlsplit(re.sub(r'[),.;]+$','',u)).hostname or '').lower().removeprefix('www.')
   if d and d not in domains: domains.append(d)
  except ValueError: pass
 return dict(tokens=[x for x,_ in tokens.most_common(180)],domains=domains[:60],termHits={k:sum(t in text for t in v) for k,v in TERMS.items()},length=len(text),urlCount=len(urls),linkCount=len(re.findall(r'<a\b',html,re.I)),imageCount=len(re.findall(r'<img\b',html,re.I)),hiddenCount=len(re.findall(r'display\s*:\s*none|visibility\s*:\s*hidden',html,re.I)),hasUnsubscribe=bool(re.search('unsubscribe|수신거부',text)),hasMoney=bool(re.search(r'\$\s?\d|\d+\s?(usd|won|원|eur)',text)),language='ko' if re.search('[가-힣]',text) else 'other')
def extract(raw):
 msg=BytesParser(policy=policy.default).parsebytes(raw); plain=[]; html=[]
 def walk(part):
  if part.get_content_disposition()=='attachment' or part.get_filename(): return
  if part.is_multipart():
   for sub in part.iter_parts(): walk(sub)
  elif part.get_content_type() in ('text/plain','text/html'):
   try: value=part.get_content()
   except Exception: return
   if isinstance(value,str): (plain if part.get_content_type()=='text/plain' else html).append(value)
 walk(msg); h='\n'.join(html); body='\n'.join(plain)
 if not body and h:
  parser=TextHTML(); parser.feed(h); body=' '.join(parser.parts)
 return str(msg.get('Subject','')),email.utils.parseaddr(str(msg.get('From','')))[1],body,h

# ---------- IMAP 메일함 이름: 수정 UTF-7 (RFC 3501) ----------
import base64
def mutf7_decode(b):
 s=b.decode('ascii','replace') if isinstance(b,bytes) else b
 out=[];i=0
 while i<len(s):
  if s[i]=='&':
   j=s.index('-',i)
   if j==i+1: out.append('&')
   else:
    chunk=s[i+1:j].replace(',','/'); chunk+='='*(-len(chunk)%4)
    out.append(base64.b64decode(chunk).decode('utf-16-be'))
   i=j+1
  else: out.append(s[i]); i+=1
 return ''.join(out)
def mutf7_encode(name):
 out=[];buf=''
 def flush():
  nonlocal buf
  if buf: out.append('&'+base64.b64encode(buf.encode('utf-16-be')).decode().rstrip('=').replace('/',',')+'-'); buf=''
 for ch in name:
  if 0x20<=ord(ch)<=0x7e:
   flush(); out.append('&-' if ch=='&' else ch)
  else: buf+=ch
 flush(); return ''.join(out)
def parse_list(lines):
 boxes=[]
 for b in lines or []:
  if not b: continue
  if isinstance(b,tuple): b=b[0]+b'"'+b[1].replace(b'\\',b'\\\\').replace(b'"',b'\\"')+b'"'
  m=re.match(rb'\((?P<f>[^)]*)\) (?P<d>"[^"]*"|NIL) (?P<n>.+)$',b)
  if not m: continue
  n=m.group('n').strip()
  if n.startswith(b'"') and n.endswith(b'"'): n=n[1:-1].replace(b'\\"',b'"').replace(b'\\\\',b'\\')
  if b'\\Noselect' in m.group('f'): continue
  try: name=mutf7_decode(n)
  except Exception: name=n.decode('ascii','replace')
  boxes.append((n.decode('ascii','replace'),name))
 return boxes
def quote_box(raw):
 return '"'+raw.replace('\\','\\\\').replace('"','\\"')+'"'

LOGIN_HELP='''
로그인 실패 — 아래를 차례로 확인하세요.
 1) 다음 메일 → 환경설정 → IMAP/POP3 에서 IMAP을 "사용함"으로 저장했는지
    https://mail.daum.net/setting/POP3IMAP
 2) 2025년 1월부터 다음 메일 IMAP 로그인에는 카카오계정 2단계 인증 + 앱 비밀번호가 필요합니다.
    카카오계정 비밀번호(웹 로그인 비밀번호)는 거부됩니다.
    카카오계정 → 계정 보안 → 2단계 인증 켜기 → 앱 비밀번호 발급 → 그 비밀번호 입력
 3) 아이디는 @ 앞부분만 (예: 978sarang) — 다음 메일 IMAP 설정 화면의 '접속 시 아이디'
 4) 비밀번호를 칠 때 한/영 키가 '한'이면 다른 글자가 들어갑니다 → 영문 상태에서 입력
 5) 여러 번 연속 실패하면 잠시 막힐 수 있으니 1~2분 뒤 다시 시도
'''
def clean_pw(pw):
 return ''.join(ch for ch in pw if ch>' ' and ch!='\x7f')
def clipboard():
 """복사해 둔 글자 (Windows). 화면에 표시하거나 저장하지 않음"""
 try:
  t=subprocess.run(['powershell','-NoProfile','-Command','Get-Clipboard -Raw'],capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=20).stdout.strip()
 except Exception: return ''
 return t if t and '\n' not in t and len(t)<=64 else ''
def ask_pw():
 print('앱 비밀번호: 복사해 둔 상태라면 붙여넣지 말고 그냥 Enter를 누르세요. (직접 입력해도 되며, 글자는 화면에 보이지 않습니다)')
 pw=clean_pw(getpass.getpass('앱 비밀번호: '))
 if not pw:
  pw=clean_pw(clipboard())
  if not pw: raise RuntimeError('복사된 비밀번호를 찾지 못했습니다. 카카오계정 화면에서 앱 비밀번호만 다시 복사한 뒤 실행하세요.')
  print('  복사해 둔 비밀번호를 사용합니다.')
 print(f'  {len(pw)}글자 입력됨 — 복사한 비밀번호의 글자 수(공백 제외)와 같은지 확인하세요.')
 if not pw.isascii(): raise RuntimeError('비밀번호에 한글이 섞였습니다. 앱 비밀번호만 다시 복사하거나, 한/영 키를 영문으로 바꾼 뒤 입력하세요.')
 return pw
class LoginRefused(RuntimeError): pass
def connect(user,pw):
 # 다음 메일 IMAP 설정 화면의 안내: 아이디는 "978sarang"처럼 @ 앞부분 (접속 시 아이디)
 local=user.split('@')[0]
 names=[local]+([user] if '@' in user else [])
 c=None
 for host in ('imap.daum.net','imap.kakao.com'):
  try: c=imaplib.IMAP4_SSL(host,993,timeout=30); break
  except OSError as e: print(f'  {host} 연결 실패: {e}')
 if c is None: raise RuntimeError('메일 서버에 연결하지 못했습니다. 인터넷 연결이나 방화벽(993 포트)을 확인하세요.')
 for name in names:
  try:
   c.login(name,pw); print(f'  {host} 로그인 성공 (아이디 {name})'); return c
  except imaplib.IMAP4.abort: raise
  except imaplib.IMAP4.error as e:
   a=e.args[0] if e.args else e
   print(f'  아이디 {name} 로그인 거부: {a.decode("utf-8","replace") if isinstance(a,bytes) else a}')
 try: c.logout()
 except Exception: pass
 raise LoginRefused(LOGIN_HELP)

def flags(data):
 return sorted(re.findall(rb'\\[A-Za-z]+',b' '.join(x for x in data if isinstance(x,bytes))))
def fetch(c,uid,what):
 typ,data=c.uid('fetch',uid,what)
 if typ!='OK': raise RuntimeError('FETCH 실패')
 return data
MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
PART=400000   # 메일 앞부분 400KB만 받음 (본문은 앞에 있고 큰 첨부파일은 받지 않음)
class SeenChanged(RuntimeError): pass
def read_mail(c,u,rawbox,box):
 """메일 한 통의 특징 (행, 사유). 읽음 표시가 바뀌면 되돌리고 SeenChanged"""
 head=fetch(c,u,'(UID FLAGS INTERNALDATE)'); before=flags(head)
 # BODY.PEEK[] = 본문을 가져와도 읽음 표시를 하지 않는 IMAP 명령
 parts=fetch(c,u,f'(UID BODY.PEEK[]<0.{PART}>)')
 raw=next((x[1] for x in parts if isinstance(x,tuple) and isinstance(x[1],bytes)),None)
 after=flags(fetch(c,u,'(UID FLAGS)'))
 if b'\\Seen' in after and b'\\Seen' not in before:
  try:
   c.select(quote_box(rawbox),readonly=False); c.uid('STORE',u,'-FLAGS','(\\Seen)'); restored='읽지 않음으로 되돌렸습니다'
  except Exception as e: restored=f'되돌리기 실패({e}) — 다음 메일에서 직접 안읽음 표시해 주세요'
  raise SeenChanged(f'[{box}] UID {u.decode()} 메일이 읽음으로 바뀌어 멈췄습니다. {restored}.')
 if not raw: return None,'본문 응답 없음'
 when=0
 for x in head:
  t=imaplib.Internaldate2tuple(x) if isinstance(x,bytes) and b'INTERNALDATE' in x else None
  if t: when=int(time.mktime(t)*1000)
 try: subject,sender,body,html=extract(raw); f=features(body,html)
 except Exception as e: return None,f'해석 실패({e})'
 if f['length']<20: return None,'본문 부족'
 return dict(sender=sender,subject=subject,features=f,uid=u.decode(),box=box,date=when,at=datetime.now(timezone.utc).isoformat()),''
def open_box(c,rawbox,box):
 # EXAMINE = 읽기 전용으로 열기: 서버가 읽음 표시(\Seen)를 바꾸지 못함
 typ,_=c.select(quote_box(rawbox),readonly=True)
 if typ!='OK': print(f'  [{box}] 열기 실패 — 건너뜀'); return None
 _,v=c.response('UIDVALIDITY'); return (v or [b''])[0].decode('ascii','replace') if v and v[0] else ''
def search(c,box,*crit):
 typ,data=c.uid('search',None,*crit)
 if typ!='OK': print(f'  [{box}] 메일 검색 실패 — 건너뜀'); return []
 return list(reversed((data[0] or b'').split()))
def ask_int(prompt,default,lo,hi):
 while True:
  t=input(f'{prompt} [{default}]: ').strip() or str(default)
  if t.isdigit(): return max(lo,min(int(t),hi))
  print('  숫자를 입력하세요.')
def load_doc():
 doc=json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {'schema':'dsc-imap-body-v1','rows':[],'processed':[]}
 if doc.get('schema')!='dsc-imap-body-v1': raise ValueError('기존 결과 형식 오류')
 return doc
def main():
 print('Daum IMAP 로컬 학습: 읽기 전용, 원문 저장 안 함. 앱 비밀번호는 저장하지 않습니다.')
 doc=load_doc(); done=set(doc.get('processed',[])); saved=doc.get('boxes',{})
 user=input('다음 메일 아이디 (예: 978sarang): ').strip()
 if not user: raise RuntimeError('아이디를 입력하세요.')
 pw=ask_pw()
 c=connect(user,pw); del pw
 me=user.split('@')[0].lower()
 def save():
  doc['processed']=sorted(done)
  tmp=OUT.with_suffix('.tmp'); tmp.write_text(json.dumps(doc,ensure_ascii=False),encoding='utf-8'); tmp.replace(OUT)
 def walk(ids,rawbox,box,on_row,on_skip):
  """메일을 하나씩 읽음. 한 통이 실패해도 계속하고, 끊기거나 중단해도 읽은 만큼 저장"""
  got=skip=0
  try:
   for k,u in enumerate(ids,1):
    try: row,why=read_mail(c,u,rawbox,box)
    except SeenChanged: raise
    except imaplib.IMAP4.abort: raise
    except (RuntimeError,imaplib.IMAP4.error) as e: print(f'  UID {u.decode()}: {e} — 다음에 다시 시도'); skip+=1; continue
    if row: on_row(u,row); got+=1
    else:
     on_skip(u); skip+=1
     if why!='본문 부족': print(f'  UID {u.decode()}: {why} — 건너뜀')
    if k%25==0: save(); print(f'  {k}/{len(ids)} · 읽음 {got} · 건너뜀 {skip}')
  finally: save()
  return got,skip
 try:
  typ,lines=c.list(); boxes=parse_list(lines)
  if not boxes: raise RuntimeError('메일함 목록을 읽지 못했습니다.')
  print('\n메일함 목록:')
  for i,(raw,name) in enumerate(boxes,1): print(f'  {i:2d}. {name}')
  def guess(key,pattern):
   names=saved.get(key)
   if names: return ','.join(str(i) for i,(_,nm) in enumerate(boxes,1) if nm in names)
   return ','.join(str(i) for i,(_,nm) in enumerate(boxes,1) if pattern and re.search(pattern,nm,re.I))
  def pick(prompt,default):
   while True:
    t=input(f'{prompt} [{default or "없음"}]: ').strip() or default
    xs=[x for x in re.split(r'[,\s]+',t or '') if x]
    bad=[x for x in xs if not x.isdigit() or not 1<=int(x)<=len(boxes)]
    if not bad: return list(dict.fromkeys(int(x) for x in xs))
    print('  목록에 없는 번호:',', '.join(bad))
  print('\n무엇을 할까요?\n  1. 학습 + 최근 받은 메일 본문 검사\n  2. 학습만\n  3. 최근 받은 메일 본문 검사만')
  mode=ask_int('번호',1,1,3)
  if mode!=3:
   print('\n번호를 쉼표로 여러 개 넣을 수 있습니다 (예: 5,6,7). 정상(ham)은 직접 정리해 둔 폴더를 고르세요. 받은편지함은 스팸이 섞여 있어 맞지 않습니다.')
   spam_sel=pick('스팸으로 학습할 메일함 번호',guess('spam','스팸|spam|junk'))
   ham_sel=[i for i in pick('정상으로 학습할 메일함 번호',guess('ham','')) if i not in spam_sel]
   if not ham_sel and not any(r.get('label')=='ham' for r in doc['rows']):
    print('\n  ※ 정상 메일함이 없으면 비교할 대상이 없어 본문 학습이 작동하지 않습니다.')
    ham_sel=[i for i in pick('정상으로 학습할 메일함 번호 (그래도 없으면 Enter)','') if i not in spam_sel]
   if not spam_sel and not ham_sel: raise ValueError('학습할 메일함을 하나 이상 고르세요.')
   doc['boxes']={'spam':[boxes[i-1][1] for i in spam_sel],'ham':[boxes[i-1][1] for i in ham_sel]}
   n=ask_int('메일함마다 학습할 최대 건수 (최신 메일부터, 처음에는 5건 시험)',300 if doc['rows'] else 5,1,5000)
   for label,sel in (('spam',spam_sel),('ham',ham_sel)):
    for idx in sel:
     rawbox,box=boxes[idx-1]; validity=open_box(c,rawbox,box)
     if validity is None: continue
     key=me+'|'+box+'|'+validity+'|'
     ids=[u for u in search(c,box,'ALL') if key+u.decode() not in done][:n]
     print(f'\n[{box}] → {"스팸" if label=="spam" else "정상"} 학습 · {len(ids)}건')
     def on_row(u,row): doc['rows'].append(dict(row,label=label)); done.add(key+u.decode())
     got,skip=walk(ids,rawbox,box,on_row,lambda u: done.add(key+u.decode()))
     print(f'  완료: 학습 {got} · 건너뜀 {skip} · 읽음 상태 변경 0')
   cnt=Counter(r['label'] for r in doc['rows'])
   print(f"\n누적 학습: 스팸 {cnt['spam']}건 · 정상 {cnt['ham']}건")
   if min(cnt['spam'],cnt['ham'])<20: print('  ※ 본문 점수는 스팸·정상이 각각 20건 이상일 때부터 쓰입니다. 5건 시험이 잘 됐으면 다시 실행해 늘려 주세요.')
  if mode!=2:
   print('\n최근 받은 메일의 본문을 읽어 스팸과 비슷한지 검사합니다. 결과는 확장프로그램의 "확인 필요"에만 올라갑니다.')
   sel=pick('검사할 메일함 번호',guess('scan',r'^inbox$|^받은\s*(편지|메일)함$'))
   days=ask_int('최근 며칠',14,1,60)
   since=datetime.now()-timedelta(days=days); crit=f'{since.day:02d}-{MON[since.month-1]}-{since.year}'
   if sel: doc.setdefault('boxes',{})['scan']=[boxes[i-1][1] for i in sel]
   old={r.get('key'):r for r in doc.get('scan',{}).get('rows',[])}
   scan=doc['scan']={'at':datetime.now(timezone.utc).isoformat(),'days':days,'rows':[]}
   for idx in sel:
    rawbox,box=boxes[idx-1]; validity=open_box(c,rawbox,box)
    if validity is None: continue
    key=me+'|'+box+'|'+validity+'|'
    ids=search(c,box,'SINCE',crit)
    if len(ids)>1000: print(f'  [{box}] {len(ids)}건 중 최신 1,000건만 검사합니다.'); ids=ids[:1000]
    reuse=[u for u in ids if key+u.decode() in old]; scan['rows']+=[old[key+u.decode()] for u in reuse]
    todo=[u for u in ids if key+u.decode() not in old]
    print(f'\n[{box}] 본문 검사 · 새로 읽을 메일 {len(todo)}건'+(f' (이미 읽은 {len(reuse)}건 재사용)' if reuse else ''))
    got,skip=walk(todo,rawbox,box,lambda u,row: scan['rows'].append(dict(row,key=key+u.decode())),lambda u: None)
    print(f'  완료: 검사 {got} · 건너뜀 {skip} · 읽음 상태 변경 0')
  save()
  print('\n결과 파일:',OUT)
  print('다음: 다음 메일 → 스팸 정리 → 규칙 관리 → [IMAP 학습 결과 가져오기]에서 이 파일을 선택하세요.')
 except imaplib.IMAP4.abort as e:
  raise RuntimeError(f'서버 연결이 끊겼습니다({e}). 읽은 만큼 저장했으니 다시 실행하면 이어서 합니다.')
 finally:
  try: c.logout()
  except Exception: pass
if __name__=='__main__':
 try: main()
 except KeyboardInterrupt: print('\n중단했습니다. 읽은 만큼 저장되어 있습니다.')
 except Exception as e: print('실패:',e)
