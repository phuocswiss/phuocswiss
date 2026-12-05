import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
process.env.PHUOCSWISS_DATA_DIR=mkdtempSync(path.join(tmpdir(),'pswiss-network-'));
process.env.PORT='0';process.env.APP_MODE='demo';
const {server}=await import('../server/index.mjs');if(!server.listening)await once(server,'listening');
const {db,one,all,run,verifyAudit}=await import('../server/db.mjs');
const origin='http://127.0.0.1:'+server.address().port;
after(async()=>{await new Promise(r=>server.close(r));db.close()});
function client(){let cookie='',csrf='';return async(route,data,key)=>{const r=await fetch(origin+'/api'+route,{method:data===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':key||crypto.randomUUID()},body:data===undefined?undefined:JSON.stringify(data)});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];const value=await r.json();if(value.csrf)csrf=value.csrf;return {status:r.status,value};};}
async function login(name){const c=client();await c('/session');assert.equal((await c('/login',{email:name+'@phuocswiss.demo',password:'phuocswiss'})).status,200);return c;}
const owner=await login('admin'),dealer=await login('dealer'),supplier=await login('supplier'),metals=await login('metals'),sales=await login('sales'),accountant=await login('accountant'),guest=client();
async function ok(c,p,b,key){const r=await c(p,b,key);assert.equal(r.status,200,JSON.stringify(r.value));return r.value;}
const offer=category=>one("SELECT * FROM network_offers WHERE category=? AND status='active'",category);
const freshOrder=id=>one('SELECT * FROM network_orders WHERE id=?',id);
const freshGroup=id=>one('SELECT * FROM network_groups WHERE id=?',id);
const orderPayload=(rows)=>({address:'Địa chỉ kiểm thử',lines:rows.map(([o,q])=>({offer_id:o.id,quantity:q,unit_price:o.trade_price,version:o.version}))});
const create=rows=>ok(dealer,'/network/orders',orderPayload(rows));
const reserve=o=>ok(owner,'/network/orders/'+o.id+'/reserve',{version:freshOrder(o.id).version});
const groupAction=(g,action,extra={})=>ok(owner,'/network/groups/'+g.id+'/fulfill',{version:freshGroup(g.id).version,action,...extra});

test('catalog isolates tier prices, pending offers, partner data and seller ownership',async()=>{
 const c=await ok(guest,'/network/catalog');assert.equal(c.tier,'retail');assert.ok(c.offers.every(o=>!('trade_price'in o)&&!('private_price'in o)&&!('stock'in o)));assert.ok(!c.offers.some(o=>o.title.startsWith('Emerald')));
 const d=await ok(dealer,'/network/catalog');assert.equal(d.tier,'trade');assert.ok(d.offers.some(o=>o.unit_price<o.retail_price));
 assert.equal((await guest('/network/admin')).status,401);assert.equal((await supplier('/network/admin')).status,403);assert.equal((await sales('/network/admin')).status,403);
 const desk=await ok(supplier,'/network/desk');assert.ok(desk.offers.every(o=>o.vendor_id===desk.partner.id));assert.ok(desk.fulfillments.every(g=>g.vendor_id===desk.partner.id));
 const foreign=offer('gold');assert.equal((await supplier('/network/offers/'+foreign.id,{...foreign,title:'Unauthorized'})).status,403);
 const suspended=one("SELECT * FROM network_partners WHERE user_id='net-demo-dealer'");await ok(owner,'/network/partners/'+suspended.id+'/review',{version:suspended.version,status:'suspended',tier:'private',review_note:'QA suspension'});assert.equal((await ok(dealer,'/network/catalog')).tier,'retail');await ok(owner,'/network/partners/'+suspended.id+'/review',{version:suspended.version+1,status:'active',tier:'trade',review_note:'QA restored'});
});
test('unapproved applicants cannot self-approve or access supplier capabilities',async()=>{
 const c=client();await c('/session');assert.equal((await c('/register',{name:'QA Applicant',email:'qa-applicant@example.test',password:'qa-review-password'})).status,201);const p=await ok(c,'/network/apply',{name:'QA Company',kind:'both',region:'Đà Nẵng',phone:'0000000000',address:'QA address'});
 assert.equal((await c('/network/partners/'+p.id+'/review',{version:1,status:'active'})).status,403);assert.equal((await ok(c,'/network/catalog')).tier,'retail');assert.equal((await c('/network/offers',{title:'No access'})).status,403);
});
test('quote snapshots reject price tampering, duplicates, stale prices and expired approval',async()=>{
 const o=offer('diamond'),payload=orderPayload([[o,1]]),key=crypto.randomUUID();const a=await ok(dealer,'/network/orders',payload,key),b=await ok(dealer,'/network/orders',payload,key);assert.equal(a.id,b.id);
 assert.equal((await dealer('/network/orders',{...payload,address:'Different'},key)).status,409);
 assert.equal((await dealer('/network/orders',orderPayload([[o,1],[o,1]]))).status,400);
 assert.equal((await dealer('/network/orders',{...payload,lines:[{...payload.lines[0],unit_price:1}]})).status,409);
 run('UPDATE network_orders SET expires_at=? WHERE id=?','2000-01-01T00:00:00.000Z',a.id);assert.equal((await owner('/network/orders/'+a.id+'/reserve',{version:1})).status,409);
 const stale=await create([[o,1]]);run('UPDATE network_offers SET version=version+1 WHERE id=?',o.id);assert.equal((await owner('/network/orders/'+stale.id+'/reserve',{version:1})).status,409);
});
test('reservation is atomic across vendors and prevents overselling, cancel releases quantity',async()=>{
 const silver=offer('silver'),diamond=offer('diamond');const a=await create([[silver,1],[diamond,1]]);run('UPDATE network_offers SET stock=reserved WHERE id=?',diamond.id);const before=offer('silver').reserved;assert.equal((await owner('/network/orders/'+a.id+'/reserve',{version:1})).status,409);assert.equal(offer('silver').reserved,before);assert.equal(freshOrder(a.id).status,'requested');run('UPDATE network_offers SET stock=8 WHERE id=?',diamond.id);
 const b=await create([[silver,silver.stock-silver.reserved]]),c=await create([[silver,1]]);await reserve(b);assert.equal((await owner('/network/orders/'+c.id+'/reserve',{version:1})).status,409);await ok(owner,'/network/orders/'+b.id+'/cancel',{version:freshOrder(b.id).version,reason:'QA release'});assert.equal(offer('silver').reserved,before);
});
test('Maison group creates one real sales document with unique serials and protects direct mutations',async()=>{
 const house=all("SELECT * FROM network_offers WHERE vendor_id IS NULL").find(o=>one("SELECT count(*) n FROM items WHERE product_id=? AND location_id=? AND status='in_stock' AND ownership='company' AND mounted_in IS NULL",o.product_id,o.location_id).n>0);
 const o=await create([[house,1]]);await reserve(o);const g=one('SELECT * FROM network_groups WHERE order_id=?',o.id);assert.ok(g.document_id);const line=one('SELECT * FROM lines WHERE document_id=?',g.document_id);assert.equal(one('SELECT status FROM items WHERE id=?',line.item_id).status,'reserved');assert.equal((await owner('/admin/documents/'+g.document_id+'/cancel',{version:2})).status,409);
 await ok(owner,'/network/orders/'+o.id+'/cancel',{version:freshOrder(o.id).version,reason:'QA release serial'});assert.equal(one('SELECT status FROM items WHERE id=?',line.item_id).status,'in_stock');
});
test('payments, shipment sequence, vendor isolation, delivery and bounded payout reconcile exactly',async()=>{
 const o=await create([[offer('silver'),2]]);await reserve(o);let g=one('SELECT * FROM network_groups WHERE order_id=?',o.id);
 assert.equal((await supplier('/network/groups/'+g.id+'/fulfill',{version:g.version,action:'pack'})).status,403);
 await groupAction(g,'pack');assert.equal((await owner('/network/groups/'+g.id+'/fulfill',{version:freshGroup(g.id).version,action:'ship',reference:'QA-SHIP'})).status,400);
 const first=Math.floor(g.total/3);await ok(owner,'/network/groups/'+g.id+'/receipt',{version:freshGroup(g.id).version,amount:first,method:'bank',reference:'QA-NET-PAY-1'});
 assert.equal((await owner('/network/groups/'+g.id+'/receipt',{version:freshGroup(g.id).version,amount:1,method:'bank',reference:'QA-NET-PAY-1'})).status,409);
 await ok(owner,'/network/groups/'+g.id+'/receipt',{version:freshGroup(g.id).version,amount:g.total-first,method:'bank',reference:'QA-NET-PAY-2'});
 assert.equal((await owner('/network/groups/'+g.id+'/receipt',{version:freshGroup(g.id).version,amount:1,method:'bank',reference:'QA-NET-OVER'})).status,400);
 await groupAction(g,'ship',{reference:'QA-NET-TRACK'});await groupAction(g,'deliver',{reference:'QA-NET-PROOF'});g=freshGroup(g.id);assert.equal(freshOrder(o.id).status,'completed');
 await ok(dealer,'/network/groups/'+g.id+'/dispute',{version:g.version,note:'QA proof dispute'});assert.equal((await owner('/network/groups/'+g.id+'/payout',{version:freshGroup(g.id).version,amount:1,reference:'QA-NET-BLOCKED',method:'bank'})).status,400);
 await ok(owner,'/network/groups/'+g.id+'/dispute',{version:freshGroup(g.id).version,note:'QA proof verified',resolve:true});
 const due=g.total-g.commission;await ok(accountant,'/network/groups/'+g.id+'/payout',{version:freshGroup(g.id).version,amount:due,reference:'QA-NET-PAYOUT',method:'bank'});assert.equal((await owner('/network/groups/'+g.id+'/payout',{version:freshGroup(g.id).version,amount:1,reference:'QA-NET-PAYOUT-OVER',method:'bank'})).status,400);
 const desk=await ok(metals,'/network/desk');assert.ok(desk.fulfillments.some(x=>x.id===g.id&&x.payout===due));const buyer=await ok(dealer,'/network/desk');const visible=buyer.orders.find(x=>x.id===o.id).groups[0];assert.ok(!('commission'in visible)&&!('payout'in visible)&&!('commission_bps'in visible.lines[0]));
});
test('paid orders cannot cancel, buyer cannot change seller states and audit/ledger remain intact',async()=>{
 const o=await create([[offer('diamond'),1]]);await reserve(o);const g=one('SELECT * FROM network_groups WHERE order_id=?',o.id);await ok(owner,'/network/groups/'+g.id+'/receipt',{version:g.version,amount:1000,method:'bank',reference:'QA-NET-CANCEL-GUARD'});assert.equal((await owner('/network/orders/'+o.id+'/cancel',{version:freshOrder(o.id).version})).status,400);assert.equal((await dealer('/network/groups/'+g.id+'/fulfill',{version:freshGroup(g.id).version,action:'pack'})).status,403);
 assert.equal(verifyAudit(),true);assert.equal(all('SELECT entry_id,sum(debit-credit) delta FROM journal_lines GROUP BY entry_id HAVING delta!=0').length,0);assert.equal(all('PRAGMA foreign_key_check').length,0);assert.equal(one('PRAGMA integrity_check').integrity_check,'ok');assert.throws(()=>run('UPDATE network_money SET amount=1'),/immutable/);
});

test('Maison delivery posts stock and the existing sales ledger once, with isolated buyer access',async()=>{
 const house=all("SELECT * FROM network_offers WHERE vendor_id IS NULL").find(o=>one("SELECT count(*) n FROM items WHERE product_id=? AND location_id=? AND status='in_stock' AND ownership='company' AND mounted_in IS NULL",o.product_id,o.location_id).n>0);
 const o=await create([[house,1]]);await reserve(o);const g=one('SELECT * FROM network_groups WHERE order_id=?',o.id),line=one('SELECT * FROM lines WHERE document_id=?',g.document_id);
 assert.ok(!(await ok(supplier,'/network/desk')).orders.some(x=>x.id===o.id));
 await ok(accountant,'/network/groups/'+g.id+'/receipt',{version:g.version,amount:g.total,reference:'QA-MAISON-RECEIPT',method:'bank'});
 assert.equal(one('SELECT sum(amount) n FROM payments WHERE document_id=?',g.document_id).n,g.total);
 await groupAction(g,'pack');await groupAction(g,'ship',{reference:'QA-MAISON-SHIP'});
 assert.equal(one('SELECT status FROM items WHERE id=?',line.item_id).status,'sold');
 assert.equal(one('SELECT status FROM documents WHERE id=?',g.document_id).status,'posted');
 assert.equal((await owner('/network/groups/'+g.id+'/fulfill',{version:freshGroup(g.id).version,action:'ship',reference:'QA-DUPLICATE'})).status,400);
 await groupAction(g,'deliver',{reference:'QA-MAISON-DELIVER'});assert.equal(freshOrder(o.id).status,'completed');
 assert.equal(verifyAudit(),true);assert.equal(all('SELECT entry_id,sum(debit-credit) delta FROM journal_lines GROUP BY entry_id HAVING delta!=0').length,0);
});
