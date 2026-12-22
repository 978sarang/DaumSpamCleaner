"""오프라인 시험: 가짜 IMAP 서버로 학습·본문 검사·이어하기·읽음 보호를 확인. 실행: python test_imap.py [결과파일]"""
import sys; sys.dont_write_bytecode=True
import re, json, builtins, tempfile, contextlib, io
from pathlib import Path
import imap_body_learner as L
from email.message import EmailMessage
NAMES={'spam':'스팸편지함','ham':'연구','inbox':'INBOX'}
class Srv:
 seen_bug=False; die_after=None; fail_uid=None; sizes=dict(spam=60,ham=60,inbox=8); bodies=0; writes=[]
 def login(s,n,p):
  if '@' in n: raise L.imaplib.IMAP4.error(b'no')
 def list(s): return 'OK',[f'(\\HasNoChildren) "/" "{L.mutf7_encode(n)}"'.encode() for n in NAMES.values()]
 def select(s,b,readonly=False):
  s.b=next(k for k,n in NAMES.items() if L.quote_box(L.mutf7_encode(n))==b); s.ro=readonly; s.touched=set(); return 'OK',[b'1']
 def response(s,k): return k,[b'7'] if k=='UIDVALIDITY' else [None]
 def logout(s): pass
 def uid(s,cmd,u,*w):
  if cmd=='STORE': Srv.writes.append((s.ro,u,w)); return 'OK',[]
  if cmd=='search':
   assert w[0]=='ALL' or (w[0]=='SINCE' and re.fullmatch(r'\d\d-[A-Z][a-z]{2}-\d{4}',w[1])),w
   return 'OK',[b' '.join(str(i).encode() for i in range(1,s.sizes[s.b]+1))]
  i=int(u); w=w[0]
  if 'BODY' not in w:
   f='\\Seen' if u in s.touched else '\\Recent'
   return 'OK',[f'{i} (UID {i} FLAGS ({f}) INTERNALDATE "{1+i%28:02d}-Dec-2026 10:00:00 +0900")'.encode()]
  assert 'BODY.PEEK[]<0.' in w
  Srv.bodies+=1
  if s.fail_uid==(s.b,i): return 'NO',[b'x']
  if s.die_after is not None and Srv.bodies>s.die_after: raise L.imaplib.IMAP4.abort('socket')
  if s.seen_bug: s.touched.add(u)
  m=EmailMessage(); m['Subject'],m['From'],t=mail(s.b,i); m.set_content(t); m.add_alternative('<p>'+t+'</p><a href="https://j%d.example.com/a">x</a>'%(i%7),subtype='html')
  m.add_attachment(b'\0'*600000,maintype='application',subtype='pdf',filename='a.pdf')
  return 'OK',[(b'1 (BODY[]<0> {9}',m.as_bytes()[:L.PART]),b')']
J='oncology radiology surgery genetics nursing dental cardiology'.split(); T='회의 프로토콜 환자등록 예산 논문초안 통계 출장'.split()
def mail(b,i):
 if b=='ham' or (b=='inbox' and i>4): return (f'{b} 일정 {i}',f'{b}{i}@lab.example.org',f'안녕하세요 선생님 {T[i%7]} 관련 자료 보내드립니다 확인 부탁드립니다 {T[(i+2)%7]} 다음주 회의에서 논의 감사합니다 {i}')
 return (f'{b} Warm hello {i}',f'{b}{i}@pub{i}.example.net',f'Greetings professor we welcome your {J[i%7]} article for our upcoming {J[(i+3)%7]} journal edition kindly respond within 48 hours regards editor {i}')
def run(answers,**kw):
 for k,v in dict(seen_bug=False,die_after=None,fail_uid=None,**{}).items(): setattr(Srv,k,kw.get(k,v))
 Srv.bodies=0; Srv.writes=[]; a=iter(answers); builtins.input=lambda p='':next(a); out=io.StringIO(); err=None
 with contextlib.redirect_stdout(out):
  try: L.main()
  except Exception as e: err=e
 return out.getvalue(),err
L.imaplib.IMAP4_SSL=lambda *a,**k:Srv(); L.getpass.getpass=lambda p:'abcd'
if __name__=='__main__':
 L.OUT=Path(tempfile.mkdtemp())/'o.json'; doc=lambda: json.loads(L.OUT.read_text(encoding='utf-8'))
 js=(Path(__file__).parent/'ai.js').read_text(encoding='utf-8')
 for k,n in [('spam','SPAM'),('phish','PHISH'),('academic','ACADEMIC'),('advertising','AD')]: assert re.findall(r"'([^']*)'",re.search(n+r'_TERMS=\[(.*?)\];',js).group(1))==L.TERMS[k],k
 # 5건 시험 → 정상 메일함을 비우면 다시 물음
 o,e=run(['978sarang','2','','','2','']); assert e is None and '비교할 대상이 없어' in o and len(doc()['rows'])==10,(o,e)
 assert all(r['date']>1.7e12 for r in doc()['rows'])
 # 연결 끊김 → 저장 후 이어하기, 메일함 선택 기억
 o,e=run(['978sarang','1','','','100','',''],die_after=30); assert '끊겼습니다' in str(e) and len(doc()['rows'])==40,(o,e,len(doc()['rows']))
 # 한 통 실패해도 계속, 다음에 재시도
 o,e=run(['978sarang','1','','','100','',''],fail_uid=('ham',3)); assert e is None,(o,e)
 assert len(doc()['rows'])==119 and len(doc()['scan']['rows'])==8
 o,e=run(['978sarang','1','','','','','']); assert e is None and len(doc()['rows'])==120 and Srv.bodies==1 and len(doc()['scan']['rows'])==8,(o,e)
 # 읽음으로 바뀌면 되돌리고 중단, 저장 내용 유지
 (L.OUT).rename(L.OUT.with_name('keep.json')); o,e=run(['978sarang','2','','2','3','5'],seen_bug=True)
 assert '읽음으로 바뀌어' in str(e) and len(Srv.writes)==1 and Srv.writes[0][0] is False
 L.OUT.with_name('keep.json').replace(L.OUT)
 if len(sys.argv)>1: Path(sys.argv[1]).write_text(L.OUT.read_text(encoding='utf-8'),encoding='utf-8')
 print('test_imap PASS')
