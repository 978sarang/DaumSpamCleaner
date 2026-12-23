"""자동 본문 검사 (Windows, Python 3.9+, 추가 설치 없음)
 설정: auto_body_setup.bat → 이 파일을 인자 없이 실행
 동작: 'run' 인자로 창 없이 실행. 3분마다 새 메일 본문을 읽기 전용으로 읽어 점수를 매기고 body_scores.json에 씀
 앱 비밀번호는 Windows DPAPI로 암호화해 이 Windows 계정에서만 풀 수 있게 저장"""
import sys; sys.dont_write_bytecode=True   # __pycache__가 생기면 Chrome이 확장 폴더를 거부함
import ctypes, getpass, imaplib, json, math, os, re, subprocess, time
from datetime import datetime, timedelta
from pathlib import Path
import imap_body_learner as L

HERE=Path(__file__).resolve().parent
DATA=Path(os.environ.get('LOCALAPPDATA') or Path.home())/'DaumSpamCleaner'
CRED,STATE,MODEL,LOCK,STOP=(DATA/n for n in ('cred.bin','state.json','model.json','lock','stop'))
SCORES=HERE/'body_scores.json'
RUNKEY,RUNNAME=r'Software\Microsoft\Windows\CurrentVersion\Run','DaumSpamBodyCheck'
TASK='DaumSpamBodyCheckWatch'   # 꺼져 있으면 10분 안에 다시 켜는 작업 스케줄러 항목 (v1.16.2)
EVERY,DAYS,MAXMAIL=180,14,1000

# ---------- 판정 모델: 제목·본문 단어의 로지스틱 회귀 ----------
FREE={'gmail.com','naver.com','hanmail.net','daum.net','hotmail.com','yahoo.com','outlook.com','nate.com','kakao.com'}
def group(sender):
 d=sender.lower().split('@')[-1]; p=d.split('.')
 d='.'.join(p[-3:] if len(p)>2 and p[-2] in ('co','or','ac','go','re') else p[-2:])
 return sender.lower() if d in FREE else d
def feat(subject,f):
 o={'b:'+t:1.0 for t in f['tokens'] if not t.isdigit()}
 for k,v in f['termHits'].items(): o['h:'+k]=min(v,4)/2
 o.update(url=math.log1p(f['urlCount'])/2,img=math.log1p(f['imageCount'])/2,len=math.log1p(f['length'])/8,unsub=float(f['hasUnsubscribe']),bias=1.0)
 for t in re.findall(r'[a-z가-힣]{2,}',subject.lower()): o['s:'+t]=1.0
 return o
def fit(X,y,epochs=25,lr=.3,lam=3e-4):
 """AdaGrad. 스팸·정상 건수 차이는 가중치로 보정"""
 import random
 n=len(y); pos=sum(y); cw=(n/(2*(n-pos)),n/(2*pos)); w={}; g={}; rnd=random.Random(1); idx=list(range(n)); rows=[list(x.items()) for x in X]
 for _ in range(epochs):
  rnd.shuffle(idx)
  for i in idx:
   r=rows[i]; e=(sigmoid(sum(w.get(k,0.0)*v for k,v in r))-y[i])*cw[y[i]]
   for k,v in r:
    a=w.get(k,0.0); d=e*v+lam*a; h=g.get(k,1e-2)+d*d; g[k]=h; w[k]=a-lr*d/math.sqrt(h)
 return w
def sigmoid(z): return 1/(1+math.exp(-max(-35,min(35,z))))
def predict(w,x): return sigmoid(sum(w.get(k,0.0)*v for k,v in x.items()))
def train(rows):
 """발신 도메인 단위로 나눈 5겹 교차검증으로 기준점(정상 오판 약 1%)을 정하고 전체로 학습"""
 last={}
 for r in rows:
  k=(r['sender'].lower(),' '.join(r['subject'].lower().split()))
  if k not in last or r.get('at','')>=last[k].get('at',''): last[k]=r
 rows=list(last.values()); y=[int(r['label']=='spam') for r in rows]
 if min(sum(y),len(y)-sum(y))<50: raise RuntimeError(f'학습한 메일이 부족합니다 (스팸 {sum(y)}건, 정상 {len(y)-sum(y)}건). run_imap_learner.bat 1번으로 각각 50건 이상 학습하세요.')
 X=[feat(r['subject'],r['features']) for r in rows]; by={}
 for i,r in enumerate(rows): by.setdefault(group(r['sender']),[]).append(i)
 folds=[[] for _ in range(5)]
 for v in sorted(by.values(),key=lambda v:(-len(v),v[0])): min(folds,key=len).extend(v)
 p=[0.0]*len(rows)
 for te in folds:
  s=set(te); tr=[i for i in range(len(rows)) if i not in s]
  if not 0<sum(y[i] for i in tr)<len(tr): continue
  w=fit([X[i] for i in tr],[y[i] for i in tr])
  for i in te: p[i]=predict(w,X[i])
 ham=sorted((q for q,t in zip(p,y) if not t),reverse=True); sp=[q for q,t in zip(p,y) if t]
 thr=max(.5,ham[int(len(ham)*.01)]+1e-6)
 high=max(.98,ham[int(len(ham)*.003)]+1e-6)   # 자동 이동용: 정상 오판 약 0.3% 이하
 w={k:round(v,5) for k,v in fit(X,y).items() if abs(v)>1e-4}
 return dict(w=w,thr=thr,high=high,catch=sum(q>thr for q in sp)/len(sp),false=sum(q>thr for q in ham)/len(ham),spam=len(sp),ham=len(ham))
def load(p,default):
 try: return json.loads(p.read_text(encoding='utf-8'))
 except (OSError,ValueError): return default
def dump(p,o):
 tmp=p.with_name(p.name+'.tmp'); tmp.write_text(json.dumps(o,ensure_ascii=False),encoding='utf-8')
 for i in range(10):
  try: tmp.replace(p); return
  except PermissionError: time.sleep(.3)   # Chrome이 읽는 순간과 겹치면 잠시 뒤 다시
def get_model(say=lambda t:None):
 """학습 파일이 바뀌었을 때만 다시 학습"""
 if not L.OUT.exists(): raise RuntimeError('학습 파일이 없습니다. run_imap_learner.bat 1번을 먼저 실행하세요.')
 st=L.OUT.stat(); key=f'v2|{st.st_size}|{st.st_mtime_ns}'; m=load(MODEL,{})
 if m.get('key')==key: return m
 rows=L.load_doc()['rows']; sig=f"v2|{len(rows)}|{rows[-1].get('at','') if rows else ''}"
 if m.get('sig')==sig: m['key']=key; dump(MODEL,m); return m   # 본문 검사만 추가된 경우
 say('판정 모델 학습 중… (1~2분 걸릴 수 있습니다)')
 m=train(rows); m.update(key=key,sig=sig); dump(MODEL,m); return m

# ---------- 앱 비밀번호: Windows DPAPI ----------
class BLOB(ctypes.Structure): _fields_=[('cbData',ctypes.c_uint32),('pbData',ctypes.POINTER(ctypes.c_char))]
def dpapi(data,encrypt):
 from ctypes import wintypes as W
 c=ctypes.WinDLL('crypt32',use_last_error=True); k=ctypes.WinDLL('kernel32'); fn=c.CryptProtectData if encrypt else c.CryptUnprotectData
 PB=ctypes.POINTER(BLOB); fn.argtypes=[PB,ctypes.c_void_p,PB,ctypes.c_void_p,ctypes.c_void_p,W.DWORD,PB]; fn.restype=W.BOOL
 k.LocalFree.argtypes=[ctypes.c_void_p]; k.LocalFree.restype=ctypes.c_void_p
 blob=lambda b:BLOB(len(b),ctypes.cast(ctypes.create_string_buffer(b,len(b)),ctypes.POINTER(ctypes.c_char)))
 out=BLOB()
 if not fn(ctypes.byref(blob(data)),None,ctypes.byref(blob(b'DaumSpamCleaner')),None,None,1,ctypes.byref(out)): raise ctypes.WinError(ctypes.get_last_error())
 try: return ctypes.string_at(out.pbData,out.cbData)
 finally: k.LocalFree(ctypes.cast(out.pbData,ctypes.c_void_p))
def save_cred(user,pw):
 raw=json.dumps([user,pw]).encode(); enc=dpapi(raw,True)
 if raw in enc or dpapi(enc,False)!=raw: raise RuntimeError('비밀번호 암호화 확인에 실패해 저장하지 않았습니다.')
 CRED.write_bytes(enc)
def load_cred(): return json.loads(dpapi(CRED.read_bytes(),False))

# ---------- 상시 실행 ----------
def single():
 """한 개만 실행: 잠금 파일. 이미 실행 중이면 None"""
 import msvcrt
 f=open(LOCK,'a+b'); f.seek(0)
 try: msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1); return f
 except OSError: f.close(); return None
def write_scores(state,model,status):
 rows=[dict(sender=r['sender'],subject=r['subject'],s=round(r['s'],3),date=r['date']) for r in state['mails'].values() if r.get('s') is not None]
 dump(SCORES,dict(schema='dsc-body-scores-v1',at=int(time.time()*1000),status=status,threshold=round(model.get('thr',1),4),high=round(model.get('high',2),4),days=DAYS,rows=rows))
def cycle(c,user,state,model):
 """메일함을 다시 열어 처음 보는 메일만 읽고 채점. 읽음 표시는 바뀌지 않음"""
 names=state['boxes']; since=datetime.now()-timedelta(days=DAYS); crit=f'{since.day:02d}-{L.MON[since.month-1]}-{since.year}'
 _,lines=c.list(); live=set(); opened=set(); new=0
 for raw,name in L.parse_list(lines):
  if name not in names: continue
  v=L.open_box(c,raw,name)
  if v is None: continue
  typ,data=c.uid('search',None,'SINCE',crit)
  if typ!='OK': continue
  opened.add(name); pre=f"{user.split('@')[0].lower()}|{name}|{v}|"
  for u in list(reversed((data[0] or b'').split()))[:MAXMAIL]:
   k=pre+u.decode(); live.add(k); old=state['mails'].get(k)
   if old and (old.get('f') or old.get('tries',0)>=3): continue
   try: row,why=L.read_mail(c,u,raw,name)
   except (L.SeenChanged,imaplib.IMAP4.abort): raise
   except (RuntimeError,imaplib.IMAP4.error): row=None
   state['mails'][k]=dict(sender=row['sender'],subject=row['subject'],date=row['date'],f=row['features'],box=name) if row else dict(tries=(old or {}).get('tries',0)+1,box=name); new+=bool(row)
 for k in [k for k,r in state['mails'].items() if k not in live and (r['box'] in opened or r['box'] not in names)]: del state['mails'][k]
 for r in state['mails'].values():
  if r.get('f') and (r.get('m')!=model['sig'] or r.get('s') is None): r['s']=predict(model['w'],feat(r['subject'],r['f'])); r['m']=model['sig']
 return new
def run(once=False):
 if HALT().exists(): return 'halted'   # 로그인 거부 등으로 일부러 멈춘 상태 → 설정을 다시 할 때까지 켜지 않음
 lock=single()
 if not lock: return 'already'
 state=load(STATE,{}); state.setdefault('mails',{}); state.setdefault('boxes',['Inbox']); model={}; c=None; wait=EVERY
 try:
  while True:
   if STOP.exists(): break
   try:
    model=get_model()
    if c is None: user,pw=load_cred(); c=L.connect(user,pw); del pw
    cycle(c,user,state,model); dump(STATE,state); write_scores(state,model,'ok'); wait=EVERY
   except L.LoginRefused: write_scores(state,model,'login'); HALT().write_text('login'); return 'login'      # 계속 두드리면 계정이 잠길 수 있어 멈춤
   except L.SeenChanged: write_scores(state,model,'seen'); HALT().write_text('seen'); return 'seen'
   except Exception as e:
    c=close(c); (DATA/'last_error.txt').write_text(f'{datetime.now():%Y-%m-%d %H:%M} {type(e).__name__}: {e}',encoding='utf-8')
    write_scores(state,model,'error'); wait=min(wait*2,1800)
   if once: break
   for _ in range(wait//3):
    if STOP.exists(): break
    time.sleep(3)
 finally: close(c); lock.close()
 return 'done'
def close(c):
 try: c and c.logout()
 except Exception: pass

# ---------- 설정 화면 ----------
def HALT(): return DATA/'halted.txt'
def watch(on):
 """작업 스케줄러: 로그온 중 10분마다 실행. 이미 돌고 있으면 바로 끝남(중복 실행 방지 잠금)"""
 try:
  if on:
   r=subprocess.run(['schtasks','/Create','/F','/SC','MINUTE','/MO','10','/TN',TASK,'/TR',f'"{pythonw()}" "{Path(__file__).resolve()}" run'],capture_output=True,text=True)
   if r.returncode: print('  (감시 작업 등록 실패 — 로그인할 때만 자동 실행됩니다)',(r.stderr or r.stdout).strip()[:200])
  else: subprocess.run(['schtasks','/Delete','/F','/TN',TASK],capture_output=True,text=True)
 except OSError as e: print('  (작업 스케줄러를 쓸 수 없음:',e,')')
def autostart(on):
 watch(on)
 import winreg
 with winreg.CreateKey(winreg.HKEY_CURRENT_USER,RUNKEY) as k:
  if on: winreg.SetValueEx(k,RUNNAME,0,winreg.REG_SZ,f'"{pythonw()}" "{Path(__file__).resolve()}" run')
  else:
   try: winreg.DeleteValue(k,RUNNAME)
   except FileNotFoundError: pass
def pythonw():
 p=Path(sys.executable).with_name('pythonw.exe'); return str(p if p.exists() else sys.executable)
def stop():
 """실행 중인 검사가 끝날 때까지 기다림"""
 STOP.write_text('1')
 try:
  for _ in range(60):
   f=single()
   if f: f.close(); return True
   time.sleep(1)
  return False
 finally: STOP.unlink(missing_ok=True)
def start(): subprocess.Popen([pythonw(),str(Path(__file__).resolve()),'run'],cwd=str(HERE),creationflags=0x00000008|0x08000000 if os.name=='nt' else 0,close_fds=True)
def setup():
 print('자동 본문 검사\n  1. 설정하고 시작 (비밀번호나 메일함을 바꿀 때도)\n  2. 상태 보기\n  3. 끄기 (저장한 비밀번호도 지움)\n  4. 다시 시작 (프로그램을 새 버전으로 바꾼 뒤)')
 mode=L.ask_int('번호',2 if CRED.exists() else 1,1,4)
 if mode==2:
  j=load(SCORES,None)
  if not CRED.exists() or not j: print('\n아직 설정하지 않았거나 첫 검사가 끝나지 않았습니다.'); return
  f=single(); live=f is None
  if f: f.close()
  print(f"\n실행 중: {'예' if live else '아니요 — 1번으로 다시 시작하세요'}\n마지막 검사: {datetime.fromtimestamp(j['at']/1000):%Y-%m-%d %H:%M} · 결과 {dict(ok='정상',login='로그인 거부 — 앱 비밀번호를 새로 만들어 1번으로 다시 설정하세요',seen='읽음 표시가 바뀌어 멈춤',error='연결 오류 — 자동으로 다시 시도합니다').get(j['status'],j['status'])}")
  if HALT().exists(): print('멈춘 이유가 남아 있어 자동으로 다시 켜지지 않습니다 → 1번(로그인 거부) 또는 4번으로 다시 시작하세요.')
  try: w=subprocess.run(['schtasks','/Query','/TN',TASK],capture_output=True,text=True).returncode==0
  except OSError: w=False
  print(f"꺼지면 10분 안에 다시 켜기: {'켜짐' if w else '꺼짐 — 4번으로 다시 시작하면 등록됩니다'}")
  print(f"채점한 메일: {len(j['rows'])}건 · 스팸과 비슷 {sum(r['s']>j['threshold'] for r in j['rows'])}건")
  if j['status']=='error' and (DATA/'last_error.txt').exists(): print('오류:',(DATA/'last_error.txt').read_text(encoding='utf-8'))
  return
 if not stop(): raise RuntimeError('실행 중인 검사를 멈추지 못했습니다. PC를 다시 시작한 뒤 시도하세요.')
 if mode==3:
  autostart(False)
  for p in (CRED,STATE,MODEL,SCORES,DATA/'last_error.txt',HALT()): p.unlink(missing_ok=True)
  print('\n껐습니다. 저장한 비밀번호와 채점 기록을 지웠습니다. 학습 파일은 그대로 있습니다.'); return
 if mode==4:
  if not CRED.exists(): raise RuntimeError('저장된 설정이 없습니다. 1번으로 먼저 설정하세요.')
  HALT().unlink(missing_ok=True); get_model(print); autostart(True); start(); print('\n새 버전으로 다시 시작했습니다. 이 창은 닫아도 됩니다.'); return
 m=get_model(print); print(f"  학습: 스팸 {m['spam']}건 · 정상 {m['ham']}건 → 처음 보는 스팸 {m['catch']:.0%} 포착 · 정상 오판 {m['false']:.1%}")
 user=input('\n다음 메일 아이디 (예: 978sarang): ').strip()
 if not user: raise RuntimeError('아이디를 입력하세요.')
 pw=L.ask_pw(); c=L.connect(user,pw)
 try: boxes=[n for _,n in L.parse_list(c.list()[1])]
 finally: close(c)
 print('\n메일함 목록:'); [print(f'  {i:2d}. {n}') for i,n in enumerate(boxes,1)]
 names=load(STATE,{}).get('boxes') or L.load_doc().get('boxes',{}).get('scan') or [n for n in boxes if n.lower()=='inbox']
 default=','.join(str(i) for i,n in enumerate(boxes,1) if n in names)
 while True:
  xs=[x for x in re.split(r'[,\s]+',input(f'자동으로 검사할 메일함 번호 [{default}]: ').strip() or default) if x]
  if xs and all(x.isdigit() and 1<=int(x)<=len(boxes) for x in xs): break
  print('  목록에 있는 번호를 입력하세요.')
 save_cred(user,pw); del pw
 st=load(STATE,{}); dump(STATE,dict(mails=st.get('mails',{}),boxes=[boxes[int(x)-1] for x in dict.fromkeys(xs)]))
 HALT().unlink(missing_ok=True); autostart(True); start()
 print('\n시작했습니다. 이 창은 닫아도 됩니다. PC를 켜고 로그인하면 자동으로 다시 시작합니다.\n처음 검사는 몇 분 걸릴 수 있습니다. 스팸이 확실한 메일은 스팸메일함으로 옮기고, 애매한 메일은 [스팸 정리] → "확인 필요"에 올립니다.')
if __name__=='__main__':
 DATA.mkdir(parents=True,exist_ok=True)
 if sys.argv[1:]==['run']:
  if sys.stdout is None: sys.stdout=sys.stderr=open(os.devnull,'w',encoding='utf-8')
  run()
 else:
  try: setup()
  except KeyboardInterrupt: print('\n취소했습니다.')
  except Exception as e: print('\n실패:',e)
