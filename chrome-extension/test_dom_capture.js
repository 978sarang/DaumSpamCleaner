const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('content.js','utf8');
const fn=src.slice(src.indexOf('  function installLocalBodyCapture(){'),src.indexOf('  installLocalBodyCapture();'));
class N{
 constructor({text='',cls='',id='',tag='div',attrs={},html=''}={}){this.innerText=text;this.className=cls;this.id=id;this.tagName=tag.toUpperCase();this.attrs=attrs;this.innerHTML=html||text;this.children=[];this.parent=null;this.style={};}
 add(n){n.parent=this;this.children.push(n);return n;}
 contains(n){for(let p=n;p;p=p.parent)if(p===this)return true;return false;}
 matches(s){return s.split(',').some(q=>{q=q.trim();if(q==='article')return this.tagName==='ARTICLE';if(q.startsWith('[class*="'))return this.className.includes(q.slice(9,-2));if(q.startsWith('[id*="'))return this.id.includes(q.slice(6,-2));if(q==='nav,header,footer,aside')return ['NAV','HEADER','FOOTER','ASIDE'].includes(this.tagName);return false;});}
 closest(s){for(let p=this;p;p=p.parent)if(p.matches(s))return p;return null;}
 getAttribute(k){return this.attrs[k]||null;}
 querySelectorAll(){return [];}
 querySelector(){return null;}
 appendChild(n){return this.add(n);}
}
function runCase(name, nodes, sender, subject, expected){
 const body=new N({tag:'body'});nodes.forEach(n=>body.add(n));
 const panelMsg={textContent:''};const panel={id:'dsc-ai-body-tools',style:{},innerHTML:'',querySelectorAll:()=>[],querySelector:()=>panelMsg};
 const doc={body,documentElement:body,title:'',getElementById:()=>null,createElement:()=>panel,querySelectorAll:(sel)=>{
   if(sel.includes('sender_email')||sel.includes('senderEmail')||sel.includes('from_email')||sel.includes('fromEmail')||sel.includes('data-testid'))return sender?[sender]:[];
   if(sel==='h1,h2,h3,[class*="subject"],[class*="Subject"]'||sel.includes('mail_subject')||sel.includes('mailSubject')||sel.includes('subject'))return subject?[subject]:[];
   const all=[]; const walk=n=>{all.push(n);n.children.forEach(walk);};nodes.forEach(walk);return all.filter(n=>n.matches(sel));
 },querySelector:(sel)=>{
   if(sel.includes('sender')||sel.includes('from_email')||sel.includes('fromEmail'))return sender||null;
   if(sel.includes('subject'))return subject||null;
   return null;
 }};
 const w={DSC_AI:{extractBodyFeatures:(t)=>({length:t.length,urlCount:0}),scoreBody:()=>({score:.1,types:[]})}};
 const context={window:w,document:doc,MutationObserver:class{observe(){}},setTimeout:(f)=>{f();return 1;},clearTimeout:()=>{},console};
 vm.createContext(context);vm.runInContext(fn+'\ninstallLocalBodyCapture();',context);
 const got=w.__DSC_BODY_META||null;
 assert.strictEqual(!!got,expected.detect,`${name}: detection mismatch`);
 if(got){assert.strictEqual(got.senderEmail,expected.email,`${name}: sender mismatch`);assert.strictEqual(got.subject,expected.subject,`${name}: subject mismatch`);assert(got.body.length>=120,`${name}: body too short`);}
 return {case:name,pass:true,detected:!!got,sender:got?.senderEmail||'',subject:got?.subject||'',bodyLength:got?.body.length||0};
}
const longSpam='Dear Professor. Submit your manuscript to our special issue. Click here. '.repeat(5);
const body1=new N({text:longSpam,cls:'mail_body',html:'<a href="https://journal.example">click</a>'});
const page1=new N({text:'Account user@hanmail.net menu '+longSpam,cls:'mail_view'});page1.add(body1);
const sender1=new N({text:'Research Office office@research.example',attrs:{'data-email':'office@research.example'}});
const subject1=new N({text:'Quarterly report',cls:'mail_subject'});
const a=runCase('explicit-body-beats-page-container',[page1,sender1,subject1],sender1,subject1,{detect:true,email:'office@research.example',subject:'Quarterly report'});
const body2=new N({tag:'article',text:'Payment failed. Verify your account. '.repeat(5)});
const sender2=new N({text:'Billing Dept',attrs:{'data-email':'billing@fake.example'}});
const subject2=new N({text:'Invoice overdue',cls:'subject'});
const b=runCase('article-fallback',[body2,sender2,subject2],sender2,subject2,{detect:false});
const noise=new N({tag:'nav',text:'navigation '.repeat(100)});
const c=runCase('navigation-only-not-detected',[noise],null,null,{detect:false});
const body3=new N({text:'Please contact victim@example.net. Verify your account. '.repeat(4),cls:'mail_body'});
const d=runCase('body-email-not-mistaken-for-sender',[body3],null,null,{detect:true,email:'',subject:''});
console.log(JSON.stringify([a,b,c,d],null,2));
