"""오프라인 시험: 자동 본문 검사 (가짜 IMAP·가짜 Windows 기능). 실행: python test_service.py"""
import sys; sys.dont_write_bytecode=True
import types, tempfile, json, builtins, io, contextlib
from pathlib import Path
import test_imap as T, imap_body_learner as L, body_service as B
D=Path(tempfile.mkdtemp()); L.OUT=D/'learn.json'
for n in ('CRED','STATE','MODEL','LOCK','STOP'): setattr(B,n,D/getattr(B,n).name)
B.DATA=D; B.SCORES=D/'body_scores.json'; reg={}; held=[]
def locking(fd,mode,n):
 if held and not held[0].closed: raise OSError
sys.modules['msvcrt']=types.SimpleNamespace(locking=locking,LK_NBLCK=2)
real=B.single
def single():
 f=real()
 if f: held[:]=[f]
 return f
B.single=single; B.dpapi=lambda b,e: bytes(x^90 for x in b); B.autostart=lambda on: reg.__setitem__('on',on); started=[]; B.start=lambda: started.append(1); B.time.sleep=lambda s:None
o,e=T.run(["978sarang","2","1","2","100"]); assert e is None,(o,e)
def setup(ans):
 a=iter(ans); builtins.input=lambda p='':next(a); out=io.StringIO()
 with contextlib.redirect_stdout(out): B.setup()
 return out.getvalue()
o=setup(['','978sarang','']); assert '시작했습니다' in o and reg['on'] and started and b'abcd' not in B.CRED.read_bytes(),o
sc=lambda: json.loads(B.SCORES.read_text(encoding='utf-8'))
with contextlib.redirect_stdout(io.StringIO()):
 T.Srv.bodies=0; assert B.run(True)=='done'; j=sc(); assert j['status']=='ok' and len(j['rows'])==8 and T.Srv.bodies==8
 flag={r['sender'].split('@')[0] for r in j['rows'] if r['s']>j['threshold']}; assert flag=={'inbox1','inbox2','inbox3','inbox4'},j
 T.Srv.sizes['inbox']=9; T.Srv.bodies=0; B.run(True); assert T.Srv.bodies==1 and len(sc()['rows'])==9          # 새 메일만 읽음
 T.Srv.sizes['inbox']=5; B.run(True); assert len(sc()['rows'])==5; T.Srv.sizes['inbox']=9                       # 사라진 메일 제거
 T.Srv.die_after=0; T.Srv.bodies=1; B.run(True); assert sc()['status']=='error' and len(sc()['rows'])==5; T.Srv.die_after=None
 B.run(True); assert sc()['status']=='ok' and len(sc()['rows'])==9                                               # 끊겨도 회복
 ok=T.Srv.login
 def bad(s,n,p): raise L.imaplib.IMAP4.error(b'denied')
 T.Srv.login=bad; assert B.run()=='login' and sc()['status']=='login'; T.Srv.login=ok                            # 거부되면 반복하지 않음
 assert B.run()=='halted'; B.HALT().unlink()                                                                     # 감시 작업이 다시 켜도 로그인하지 않음 (v1.16.2)
 T.Srv.sizes['inbox']=10; T.Srv.seen_bug=True; T.Srv.writes=[]; assert B.run()=='seen' and T.Srv.writes; T.Srv.seen_bug=False
 assert B.run()=='halted'; B.HALT().unlink()
 h=B.single(); assert B.run()=='already'; h.close()                                                              # 두 개가 동시에 돌지 않음
assert '채점한 메일' in setup(['2'])
B.HALT().write_text('login'); n0=len(started); assert '다시 시작했습니다' in setup(['4']) and not B.HALT().exists() and len(started)==n0+1; assert sc()['high']>=.98
o=setup(['3']); assert not B.CRED.exists() and not B.SCORES.exists() and reg['on'] is False and L.OUT.exists()
print('test_service PASS')
