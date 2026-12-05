import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';
import {one,run,id,now,hash,verifyPassword,passwordHash,transaction,idempotent,audit,requireValue as need,str,mode,roles,dataDir} from './db.mjs';
import {initialize} from './seed.mjs';
import {apiGet,apiWrite} from './api.mjs';
import {queueNotification,startNotificationWorker} from './notifications.mjs';
import {initializeNetwork} from './network.mjs';
initialize();
initializeNetwork();
const stopNotifications=startNotificationWorker();
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist');
const base=('/'+(process.env.BASE_PATH||'').replace(/^\/+|\/+$/g,'')).replace(/\/$/,'');
const cookieName='pswiss_session',previewPassword=process.env.PREVIEW_PASSWORD||'',port=Number(process.env.PORT||4175),host=process.env.HOST||(process.argv.includes('--lan')?'0.0.0.0':'127.0.0.1');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf','.ico':'image/x-icon'};
function throttle(key,max){const r=one('SELECT * FROM rate_limits WHERE key=?',key),expires=Date.now()+900000;if(r&&r.expires_at>Date.now()){need(r.count<max,'Quá nhiều lần thử. Vui lòng thử lại sau 15 phút.',429);run('UPDATE rate_limits SET count=count+1 WHERE key=?',key);}else run('INSERT INTO rate_limits VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=1,expires_at=excluded.expires_at',key,1,expires);}
function safeUser(u){return u?{id:u.id,name:u.name,email:u.email,role:u.role,location_id:u.location_id,permissions:roles[u.role]}:null;}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
async function body(req){const chunks=[];let n=0;for await(const b of req){n+=b.length;need(n<=8*1024*1024,'Yêu cầu quá lớn.',413);chunks.push(b);}const text=Buffer.concat(chunks).toString();if(req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return Object.fromEntries(new URLSearchParams(text));try{const b=JSON.parse(text||'{}');need(b&&typeof b==='object'&&!Array.isArray(b),'Dữ liệu không hợp lệ.');return b;}catch(e){if(e.status)throw e;throw Object.assign(new Error('JSON không hợp lệ.'),{status:400});}}
function gate(csrf,error=''){return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phước Swiss · Private preview</title><style>body{margin:0;background:#3e0b22;color:#f6ede0;min-height:100vh;display:grid;place-items:center;font:16px system-ui}main{width:min(380px,80vw);padding:55px 25px;text-align:center}h1{font:42px Georgia;letter-spacing:4px}small{letter-spacing:3px;color:#d5b790}input,button{box-sizing:border-box;width:100%;padding:16px;border:1px solid #bd9c78;margin-top:16px;font:inherit}button{background:#dac39d;color:#3e0b22;cursor:pointer}input{background:#ffffff0a;color:white}p{line-height:1.7}label{display:block;text-align:left;margin-top:30px}.error{color:#ffd5c6}</style></head><body><main><small>PRIVATE PREVIEW</small><h1>PHƯỚC SWISS</h1><p>Một thế giới dành riêng cho bạn.</p><form method="post" action="${base}/preview-login"><input type="hidden" name="csrf" value="${csrf}"><label>Mật khẩu xem trước<input type="password" name="password" required autocomplete="current-password" autofocus></label><button type="submit">Bước vào Phước Swiss</button><p class="error">${error}</p></form></main></body></html>`;}
export const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
 try{
  const url=new URL(req.url,'http://localhost'),pathname=decodeURIComponent(url.pathname);if(base&&pathname===base){res.writeHead(308,{Location:base+'/'});return res.end();}need(!base||pathname.startsWith(base+'/'),'Không tìm thấy trang.',404);const p=base?pathname.slice(base.length):pathname;
  if (p === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
    one('SELECT 1');
    res.writeHead(200, {'Content-Type':'text/plain; charset=utf-8'});
    return res.end(req.method === 'HEAD' ? undefined : 'ok');
  }
  const secure=!!req.socket.encrypted||(process.env.TRUST_PROXY==='1'&&req.headers['x-forwarded-proto']==='https');
  const tokens=Object.fromEntries((req.headers.cookie||'').split(';').map(v=>v.trim().split('=')));let session=one('SELECT * FROM sessions WHERE hash=? AND expires_at>?',hash(tokens[cookieName]||''),Date.now());
  const newSession=(userId=null,previewOk=0)=>{if(session)run('DELETE FROM sessions WHERE hash=?',session.hash);const token=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex'),digest=hash(token);run('INSERT INTO sessions VALUES(?,?,?,?,?)',digest,userId,csrf,Date.now()+8*3600000,previewOk);session=one('SELECT * FROM sessions WHERE hash=?',digest);res.setHeader('Set-Cookie',`${cookieName}=${token}; Path=${base||'/'}; HttpOnly; SameSite=Strict; Max-Age=28800${secure?'; Secure':''}`);};
  if(!session)newSession();
  let user=session.user_id?one('SELECT * FROM users WHERE id=? AND active=1',session.user_id):null;
  const mutation=!['GET','HEAD'].includes(req.method);let data={};
  if(mutation){need(req.method==='POST','Phương thức không hỗ trợ.',405);const origin=req.headers.origin;const expected=process.env.PUBLIC_ORIGIN||`${secure?'https':'http'}://${req.headers.host}`;need(origin===expected,'Nguồn yêu cầu không hợp lệ.',403);data=await body(req);need((req.headers['x-csrf-token']||data.csrf)===session.csrf,'Phiên bảo vệ đã thay đổi. Tải lại trang.',403);}
  if(p==='/preview-login'&&mutation){throttle('preview:'+req.socket.remoteAddress,12);const candidate=hash(str(data.password,128));need(timingSafeEqual(Buffer.from(candidate),Buffer.from(hash(previewPassword))),'Mật khẩu không đúng.',401);newSession(user?.id,1);res.writeHead(303,{Location:base+'/'});return res.end();}
  if(previewPassword&&!session.preview_ok){if(p.startsWith('/api/'))return json(res,401,{error:'Vui lòng đăng nhập trang preview.'});res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(gate(session.csrf));}
  if(p.startsWith('/api/')){
   const route=p.slice(4);
   if(route==='/session'&&!mutation)return json(res,200,{user:safeUser(user),csrf:session.csrf,demo:mode==='demo'});
   if(route==='/health'&&!mutation)return json(res,200,{ok:true,mode});
   if(route==='/login'&&mutation){const email=str(data.email,150).toLowerCase();throttle('login-ip:'+req.socket.remoteAddress,30);throttle('login:'+email,10);const found=one('SELECT * FROM users WHERE email=? AND active=1',email);need(verifyPassword(str(data.password,128),found?.password_hash||passwordHash('dummy-password'))&&found,'Email hoặc mật khẩu không đúng.',401);const previewOk=session.preview_ok;transaction(()=>{newSession(found.id,previewOk);audit(found.id,'auth.login',found.id);});run('DELETE FROM rate_limits WHERE key=?','login:'+email);return json(res,200,{user:safeUser(found),csrf:session.csrf,demo:mode==='demo'});}
   if(route==='/logout'&&mutation){newSession(null,session.preview_ok);return json(res,200,{user:null,csrf:session.csrf,demo:mode==='demo'});}
   if(route==='/register'&&mutation){throttle('register:'+req.socket.remoteAddress,6);const email=str(data.email,150).toLowerCase(),password=str(data.password,128);need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&password.length>=12,'Nhập email hợp lệ và mật khẩu tối thiểu 12 ký tự.');need(!one('SELECT id FROM users WHERE email=?',email),'Email đã được sử dụng.',409);const uid=id('customer_');transaction(()=>{run('INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',uid,str(data.name,100),email,passwordHash(password),'customer',now());newSession(uid,session.preview_ok);queueNotification('registration',uid,{name:str(data.name,100),email});audit(uid,'auth.register',uid);});return json(res,201,{user:safeUser(one('SELECT * FROM users WHERE id=?',uid)),csrf:session.csrf,demo:mode==='demo'});}
   let result;if(mutation){if(route==='/network/apply')throttle('partner:'+req.socket.remoteAddress,6);if(route==='/requests')throttle('requests:'+req.socket.remoteAddress,25);result=idempotent(user?.id||session.hash,str(req.headers['idempotency-key'],100),{route,data},()=>apiWrite(user,route,data));}else result=apiGet(user,route,url);
   if(result?.raw){res.writeHead(200,{'Content-Type':result.mime,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`});return res.end(result.raw);}return json(res,200,result);
  }
  need(!mutation,'Không tìm thấy thao tác.',404);
  if(p==='/store/products.js'){const result=apiGet(null,'/catalog',url),catalog=result.products.map(x=>({...x,images:x.images.map(row=>({...row,image:base+'/brand-assets/'+row.image})),image:base+'/brand-assets/'+x.image,category:x.gender,product_category:x.category}));res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8'});return res.end('let products = '+JSON.stringify(catalog)+'; const catalogLocations = '+JSON.stringify(result.locations)+';');}
  const media=p.match(/^\/brand-assets\/(product-[a-f0-9-]+\.(?:png|jpg|webp))$/);if(media){const file=one('SELECT * FROM product_media WHERE name=?',media[1]);need(file,'Ảnh không tồn tại.',404);res.writeHead(200,{'Content-Type':file.mime});return res.end(req.method==='HEAD'?undefined:readFileSync(path.join(dataDir,'files',file.name)));}
  const store=p==='/'||p==='/index.html';let file=path.resolve(root,'.'+(store?'/store/index.html':p));need(file.startsWith(root+path.sep),'Đường dẫn không hợp lệ.',403);
  if(!existsSync(file)||!statSync(file).isFile()){need(!path.extname(p),'Không tìm thấy tài nguyên.',404);file=path.join(root,'index.html');}
  let content=readFileSync(file);if(path.extname(file)==='.html')content=Buffer.from(content.toString().replace('<base href="/">',`<base href="${base}/">`).replace('</head>',`<meta name="app-base" content="${base}"></head>`));res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(req.method==='HEAD'?undefined:content);
 }catch(error){const status=error.status||500;if(status===500)console.error(error.stack);if(req.url.endsWith('/preview-login')){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});res.end('<p>Không thể đăng nhập. <a href="'+base+'/">Thử lại</a></p>');}else json(res,status,{error:status===500?'Không thể hoàn tất thao tác. Kiểm tra dữ liệu và thử lại.':error.message});}
});
server.on('close',stopNotifications);
server.listen(port,host,()=>{console.log(`Phước Swiss ${mode} · http://127.0.0.1:${port}${base}/`);if(host==='0.0.0.0')for(const addresses of Object.values(networkInterfaces()))for(const address of addresses||[])if(address.family==='IPv4'&&!address.internal)console.log(`LAN: http://${address.address}:${port}${base}/`);});
