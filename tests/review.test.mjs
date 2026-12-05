import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
process.env.PHUOCSWISS_DATA_DIR=mkdtempSync(path.join(tmpdir(),'pswiss-review-'));
process.env.PORT='0';process.env.NOTIFICATIONS_ENABLED='0';
const {server}=await import('../server/index.mjs');if(!server.listening)await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const {db,one,all,run,transaction,verifyAudit}=await import('../server/db.mjs');
const {queueNotification,dispatchNotifications,spfPermitsSender}=await import('../server/notifications.mjs');
after(async()=>{await new Promise(r=>server.close(r));db.close()});
function client(){let cookie='',csrf='';return async(route,data,key)=>{const res=await fetch(origin+'/api'+route,{method:data===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':key||crypto.randomUUID()},body:data===undefined?undefined:JSON.stringify(data)});cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie;const value=await res.json();if(value.csrf)csrf=value.csrf;return {status:res.status,value}}}
const admin=client();await admin('/session');await admin('/login',{email:'admin@phuocswiss.demo',password:'phuocswiss'});
const seed={sku:'REVIEW-001',name:'Nhẫn Thụy Sĩ',short_name:'Dấu ấn',category:'jewelry',location_ids:['danang'],gender:'unisex',collection:'signature',image:'ring-151.png',public:true,description:'Mô tả tiếng Việt từ quản trị',material:'Vàng hồng 18K',price:2000000};

test('storefront publishes new products with retail prices, complete counts, categories and showroom assignments',async()=>{
 const guest=client(),before=(await guest('/catalog')).value.total;
 const created=[];
 for(let i=0;i<12;i++){
  const response=await admin('/admin/catalog',{...seed,sku:'HOME-'+i,public:undefined,name:i===0?'Dây chuyền nam':'Sản phẩm home '+i,jewelry_type:['necklace','earrings','bracelet','pendant'][i%4],gender:i%2?'women':'men',price:12500000+i,default_cost:9000000,location_ids:['danang','saigon']});
  assert.equal(response.status,200);created.push(response.value);
 }
 const catalog=(await guest('/catalog')).value;
 assert.equal(catalog.total,before+12);assert.equal(catalog.products.length,catalog.total);
 let p=catalog.products.find(p=>p.id===created[0].id);
 assert.equal(p.jewelry_type,'necklace');assert.equal(p.price,12500000);assert.match(p.price_label,/12\.500\.000/);assert.deepEqual(p.location_ids,['danang','saigon']);assert.equal(p.locations.length,2);assert.ok(!('default_cost' in p)&&!('cost' in p));
 assert.ok((await admin('/admin/catalog?location=danang')).value.rows.some(p=>p.id===created[0].id));
 assert.ok(!(await admin('/admin/catalog?location=ongichkhiem')).value.rows.some(p=>p.id===created[0].id));
 let updated=(await admin('/admin/catalog/'+created[0].id,{...created[0],public:true,show_price:false})).value;
 assert.equal((await guest('/catalog')).value.products.find(p=>p.id===updated.id).price,null);
 updated=(await admin('/admin/catalog/'+updated.id,{...updated,public:false})).value;
 assert.ok(!(await guest('/catalog')).value.products.some(p=>p.id===updated.id));
 for(const locations of [[],['missing'],['central'],['danang','danang']]){
  assert.equal((await admin('/admin/catalog',{...seed,sku:'INVALID-LOCATION',location_ids:locations})).status,400);
 }
 assert.equal((await admin('/admin/catalog',{...seed,sku:'BAD-TYPE',jewelry_type:'invalid'})).status,400);
 const script=await fetch(origin+'/store/products.js').then(r=>r.text());assert.match(script,/let products =/);assert.match(script,/"jewelry_type":"earrings"/);assert.match(script,/"price":12500001/);assert.ok(!script.includes('default_cost'));
});

test('product gallery persists ordered images, cover and captions, supports removal, and rejects stale or unauthorized writes',async()=>{
 const images=[{image:'ring-151.png',alt:'Góc chính'},{image:'ring-149.png',alt:'Góc nghiêng'}];
 let result=await admin('/admin/catalog',{...seed,sku:'GALLERY-001',images});assert.equal(result.status,200);let product=result.value;
 assert.deepEqual(product.images,images);assert.equal(product.image,images[0].image);
 assert.deepEqual((await admin('/catalog')).value.products.find(p=>p.id===product.id).images,images);
 assert.deepEqual((await admin('/admin/catalog')).value.rows.find(p=>p.id===product.id).images,images);
 const route='/admin/catalog/'+product.id+'/images',key=crypto.randomUUID(),payload={version:product.version,images:images.slice().reverse()};
 result=await admin(route,payload,key);assert.equal(result.status,200);product=result.value;assert.equal(product.image,'ring-149.png');
 assert.equal((await admin(route,payload,key)).value.version,product.version);
 assert.equal((await admin(route,payload)).status,409);
 const viewer=client();await viewer('/session');await viewer('/login',{email:'viewer@phuocswiss.demo',password:'phuocswiss'});
 assert.equal((await viewer(route,{version:product.version,images:[]})).status,403);
 for(const invalid of [[images[0],images[0]],[{image:'../../secret',alt:''}],[{image:'product-does-not-exist.png',alt:''}],Array(13).fill(images[0]),[{image:'ring-151.png',alt:'x'.repeat(181)}]]){
  assert.equal((await admin(route,{version:product.version,images:invalid})).status,400);
  assert.equal(one('SELECT version FROM products WHERE id=?',product.id).version,product.version);
 }
 // A metadata-only save must not lose the gallery.
 const {images:omitted,...metadata}=product;product=(await admin('/admin/catalog/'+product.id,{...metadata,public:true,name:'Tên đã đổi'})).value;
 assert.equal(product.images.length,2);assert.equal(product.images[0].image,'ring-149.png');
 product=(await admin(route,{version:product.version,images:[{image:'ring-151.png',alt:'Mặt trước đã cập nhật'}]})).value;
 assert.equal(product.images.length,1);assert.equal(product.image,'ring-151.png');
 product=(await admin(route,{version:product.version,images:[]})).value;
 assert.deepEqual(product.images,[]);assert.equal(product.image,'brand-emblem.png');
 assert.deepEqual((await admin('/catalog')).value.products.find(p=>p.id===product.id).images,[]);
 assert.ok(all("SELECT * FROM audit WHERE subject=? AND action='catalog.images_updated'",product.id).length>=3);
});
test('catalog create/update/delete/restore preserves stock, versions and publication controls',async()=>{
 const created=await admin('/admin/catalog',seed);assert.equal(created.status,200);let p=created.value;
 assert.ok((await admin('/catalog')).value.products.some(r=>r.id===p.id));
 const updated=await admin('/admin/catalog/'+p.id,{...p,name:'Tên đã sửa',public:true});assert.equal(updated.status,200);
 assert.equal((await admin('/admin/catalog/'+p.id,{...p,name:'Stale'})).status,409);p=updated.value;
 assert.equal((await admin('/admin/catalog/'+p.id+'/delete',{version:p.version,confirm_sku:'wrong'})).status,400);
 const key=crypto.randomUUID(),payload={version:p.version,confirm_sku:p.sku};
 assert.equal((await admin('/admin/catalog/'+p.id+'/delete',payload,key)).status,200);
 assert.equal((await admin('/admin/catalog/'+p.id+'/delete',payload,key)).status,200);
 assert.ok(!(await admin('/catalog')).value.products.some(r=>r.id===p.id));
 assert.ok((await admin('/admin/catalog')).value.rows.find(r=>r.id===p.id).deleted_at);
 p=one('SELECT * FROM products WHERE id=?',p.id);
 assert.equal((await admin('/admin/catalog/'+p.id,{...p,public:true})).status,409);
 assert.equal((await admin('/admin/catalog/'+p.id+'/restore',{version:p.version})).status,200);
 p=one('SELECT * FROM products WHERE id=?',p.id);assert.equal(p.public,0);assert.equal(p.status,'archived');
 const before=one("SELECT count(*) n FROM items WHERE product_id='151'").n;
 const original=one("SELECT * FROM products WHERE id='151'");
 assert.equal((await admin('/admin/catalog/151/delete',{version:original.version,confirm_sku:original.sku})).status,200);
 assert.equal(one("SELECT count(*) n FROM items WHERE product_id='151'").n,before);
 assert.equal(one("SELECT count(*) n FROM network_offers WHERE product_id='151' AND status='active'").n,0);
 assert.equal((await admin('/admin/catalog/missing',seed)).status,404);
});
test('catalog permissions and uploaded image validation are enforced server-side',async()=>{
 const viewer=client();await viewer('/session');await viewer('/login',{email:'viewer@phuocswiss.demo',password:'phuocswiss'});
 assert.equal((await viewer('/admin/catalog',seed)).status,403);
 assert.equal((await viewer('/admin/catalog/149/delete',{confirm_sku:'PS-149',version:1})).status,403);
 assert.equal((await admin('/admin/catalog/image',{base64:Buffer.from('<svg onload=alert(1)>').toString('base64')})).status,400);
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6kAAAAASUVORK5CYII=';
 const upload=await admin('/admin/catalog/image',{base64:png});assert.equal(upload.status,200);
 const response=await fetch(origin+'/brand-assets/'+upload.value.image);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'),png);
 assert.equal((await admin('/admin/catalog',{...seed,sku:'IMAGE-002',image:upload.value.image})).status,200);
 assert.equal((await admin('/admin/catalog',{...seed,sku:'BAD-IMAGE',image:'ring-999.png'})).status,400);
});
test('all customer form notifications are transactional, idempotent and carry complete details without passwords',async()=>{
 const guest=client();await guest('/session');
 for(const kind of ['appointment','bespoke','quote']){
  const payload={kind,name:'QA thông báo',contact:'review@example.com',date:'2027-12-31',time:'Buổi sáng',note:'Kiểm tra tiếng Việt',items:['149']},key=crypto.randomUUID();
  const r=await guest('/requests',payload,key);assert.equal(r.status,200);
  await guest('/requests',payload,key);
  const rows=all('SELECT * FROM notification_outbox WHERE subject_id=?',r.value.id);assert.equal(rows.length,1);assert.equal(rows[0].recipient,'lexuan2201@gmail.com');assert.match(rows[0].body,/QA thông báo/);assert.match(rows[0].body,/PS-149/);
 }
 const invalid=await guest('/requests',{kind:'appointment',name:'Invalid',contact:'bad',date:'2027-12-31'});assert.equal(invalid.status,400);
 const password='OnlyForRegistrationTest';const registered=await guest('/register',{name:'Khách mới',email:'new-review@example.com',password});assert.equal(registered.status,201);
 assert.equal((await guest('/network/apply',{name:'Đối tác QA',kind:'dealer',phone:'0899231687',region:'Đà Nẵng',address:'Showroom QA'})).status,200);
 const rows=all('SELECT * FROM notification_outbox');assert.equal(rows.length,5);assert.ok(rows.every(r=>!r.body.includes(password)));
 assert.throws(()=>transaction(()=>{queueNotification('quote','rollback',{name:'Rollback'});throw new Error('rollback')}));assert.equal(one("SELECT id FROM notification_outbox WHERE subject_id='rollback'"),undefined);
 assert.equal((await guest('/admin/notifications')).status,401);
});
test('notification worker records acceptance, retries failure and exposes a truthful LOCAL status',async()=>{
 assert.equal((await admin('/admin/notifications')).value.enabled,false);
 let sent=[];await dispatchNotifications({sendMail:async message=>{sent.push(message);return {accepted:['lexuan2201@gmail.com'],response:'250 test accepted'}}});
 assert.equal(sent.length,5);assert.ok(sent.every(m=>m.disableFileAccess&&m.disableUrlAccess&&m.messageId));
 assert.equal(one("SELECT count(*) n FROM notification_outbox WHERE status='accepted'").n,5);
 queueNotification('quote','retry',{name:'Retry'});
 for(let i=0;i<5;i++){run("UPDATE notification_outbox SET next_attempt_at=0 WHERE subject_id='retry'");await dispatchNotifications({sendMail:async()=>{throw Object.assign(new Error('Offline'),{code:'ECONNREFUSED'})}})}
 const failed=one("SELECT * FROM notification_outbox WHERE subject_id='retry'");assert.equal(failed.status,'failed');assert.equal(failed.attempts,5);
 assert.equal((await admin('/admin/notifications/'+failed.id+'/retry',{})).status,200);
 assert.equal(one('SELECT status FROM notification_outbox WHERE id=?',failed.id).status,'queued');
 assert.equal(verifyAudit(),true);assert.equal(one('PRAGMA integrity_check').integrity_check,'ok');assert.equal(all('PRAGMA foreign_key_check').length,0);
});

test('SPF preflight handles split TXT values and blocks missing, duplicate or different sender records',()=>{
 assert.equal(spfPermitsSender([['v=spf1 ip4:176.97.71.129 ', '~all']],'176.97.71.129'),true);
 assert.equal(spfPermitsSender([['v=spf1 ip4:176.97.71.129/32 -all']],'176.97.71.129'),true);
 assert.equal(spfPermitsSender([],'176.97.71.129'),false);
 assert.equal(spfPermitsSender([['v=spf1 ip4:176.97.71.129 ~all'],['v=spf1 -all']],'176.97.71.129'),false);
 assert.equal(spfPermitsSender([['v=spf1 ip4:176.97.71.130 ~all']],'176.97.71.129'),false);
});
