import {all,one,run,id,now,str,integer,choice,requireValue as need,version,audit,journal,mode,transaction,passwordHash,setting,saveSetting} from './db.mjs';
import {queueNotification} from './notifications.mjs';
import * as domain from './domain.mjs';

const categories=['jewelry','diamond','gemstone','gold','silver','pearl'];
const staff=u=>!!u&&['owner','manager','accountant'].includes(u.role);
const manage=u=>need(u&&['owner','manager'].includes(u.role),'Cần quyền quản lý mạng lưới.',403);
const finance=u=>need(staff(u),'Cần quyền đối soát tài chính.',403);
const member=u=>u?one('SELECT * FROM network_partners WHERE user_id=?',u.id):null;
const signed=u=>need(u,'Vui lòng đăng nhập để tiếp tục.',401);
const partnerVendor=u=>{signed(u);const p=member(u);need(p&&p.status==='active'&&['vendor','both'].includes(p.kind),'Tài khoản nhà cung ứng chưa được chấp thuận.',403);return p;};
const rate=(amount,bps)=>Number((BigInt(amount)*BigInt(bps)+5000n)/10000n);
const amountTotal=values=>integer(values.reduce((a,b)=>a+b,0),0,1000000000000);
const tierFor=u=>{const p=member(u);return p?.status==='active'&&['dealer','both'].includes(p.kind)?p.tier:'retail';};
const price=(offer,tier)=>offer[tier+'_price'];
const reference=prefix=>prefix+'-'+now().slice(2,10).replaceAll('-','')+'-'+id().slice(0,6).toUpperCase();
const companyAvailable=o=>one("SELECT count(*) n FROM items WHERE product_id=? AND location_id=? AND status='in_stock' AND ownership='company' AND mounted_in IS NULL",o.product_id,o.location_id).n;
const reserved=o=>o.vendor_id?o.reserved:one("SELECT count(*) n FROM items WHERE product_id=? AND location_id=? AND status='reserved' AND ownership='company'",o.product_id,o.location_id).n;
const available=o=>o.vendor_id?o.stock-o.reserved:companyAvailable(o);
const passport=o=>({material:o.material,origin_type:o.origin_type,report_lab:o.report_lab,report_number:o.report_number,weight_mg:o.weight_mg,carat_milli:o.carat_milli,purity:o.purity,provenance:o.provenance});
const offerRows=()=>all('SELECT o.*,p.name seller_name,p.status seller_status,l.name location_name FROM network_offers o LEFT JOIN network_partners p ON p.id=o.vendor_id LEFT JOIN locations l ON l.id=o.location_id ORDER BY o.created_at,o.id');
const activeOffer=o=>o.status==='active'&&(!o.vendor_id||o.seller_status==='active');
function publicOffer(o,tier){return {id:o.id,title:o.title,category:o.category,material:o.material,description:o.description,image:o.image,seller_name:o.seller_name||'Phước Swiss Maison',source:o.vendor_id?'partner':'maison',location:o.location_name||'Giao từ đối tác',available:available(o),min_quantity:o.min_quantity,lead_days:o.lead_days,unit_price:price(o,tier),retail_price:o.retail_price,tier,version:o.version,passport:passport(o)};}
function groupView(g){return {...g,lines:all('SELECT * FROM network_order_lines WHERE group_id=?',g.id).map(l=>({...l,passport:JSON.parse(l.passport)})),money:all('SELECT id,kind,amount,reference,method,created_at FROM network_money WHERE group_id=? ORDER BY created_at',g.id),document_code:g.document_id?one('SELECT code FROM documents WHERE id=?',g.document_id)?.code:null};}
function orderView(order){return {...order,buyer_name:one('SELECT name FROM users WHERE id=?',order.buyer_id)?.name,groups:all('SELECT * FROM network_groups WHERE order_id=? ORDER BY created_at,id',order.id).map(groupView)};}
function buyerOrderView(order){const value=orderView(order);value.groups=value.groups.map(({commission,payout,money,vendor_id,...g})=>({...g,lines:g.lines.map(({commission_bps,...l})=>l),money:money.filter(m=>m.kind==='receipt')}));return value;}
function normalize(value){return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').toLowerCase();}
function filteredOffers(rows,url){const q=normalize(url.searchParams.get('q')||''),category=url.searchParams.get('category');return rows.filter(o=>(!category||o.category===category)&&(!q||normalize([o.title,o.material,o.seller_name,o.report_number].join(' ')).includes(q)));}
function catalog(user,url){const tier=tierFor(user);return {tier,demo:mode==='demo',currency:'VND',categories,offers:filteredOffers(offerRows().filter(activeOffer),url).map(o=>publicOffer(o,tier))};}
export function networkGet(user,p,url){
 if(p==='/network/catalog')return catalog(user,url);
 signed(user);
 if(p==='/network/desk'){
  const partner=member(user),canSell=partner?.status==='active'&&['vendor','both'].includes(partner.kind);
  return {partner,tier:tierFor(user),orders:all('SELECT * FROM network_orders WHERE buyer_id=? ORDER BY created_at DESC LIMIT 100',user.id).map(buyerOrderView),offers:partner?offerRows().filter(o=>o.vendor_id===partner.id).map(o=>({...o,available:available(o),reserved:reserved(o)})):[],fulfillments:canSell?all('SELECT g.*,o.code order_code,o.address delivery_address FROM network_groups g JOIN network_orders o ON o.id=g.order_id WHERE g.vendor_id=? ORDER BY g.created_at DESC LIMIT 100',partner.id).map(groupView):[],can_sell:canSell};
 }
 if(p==='/network/admin'){
  finance(user);const partners=all('SELECT p.*,u.email FROM network_partners p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC');
  const offers=filteredOffers(offerRows(),url).map(o=>({...o,available:available(o),reserved:reserved(o)}));
  const orders=all('SELECT * FROM network_orders ORDER BY created_at DESC LIMIT 200').map(orderView);
  const groups=all('SELECT g.*,o.code order_code FROM network_groups g JOIN network_orders o ON o.id=g.order_id ORDER BY g.created_at DESC LIMIT 300').map(groupView);
  return {partners,offers,orders,groups,product_options:all("SELECT id value,name label FROM products WHERE status='active'"),location_options:all('SELECT id value,name label FROM locations WHERE active=1'),can_manage:['owner','manager'].includes(user.role),metrics:{partners:partners.filter(p=>p.status==='active').length,offers:offers.filter(activeOffer).length,requests:one("SELECT count(*) n FROM network_orders WHERE status='requested'").n,reserved:one("SELECT count(*) n FROM network_orders WHERE status IN ('reserved','processing')").n,volume:one("SELECT coalesce(sum(total),0) n FROM network_orders WHERE status!='cancelled'").n,receivable:one("SELECT coalesce(sum(total-paid),0) n FROM network_groups WHERE status NOT IN ('requested','cancelled')").n,vendor_due:one("SELECT coalesce(sum(total-commission-payout),0) n FROM network_groups WHERE vendor_id IS NOT NULL AND status='delivered'").n,commission:one("SELECT coalesce(sum(commission),0) n FROM network_groups WHERE vendor_id IS NOT NULL AND status='delivered'").n}};
 }
 need(false,'Không tìm thấy dữ liệu phân phối.',404);
}

function party(kind,name,email=''){const pid=id('party_');run('INSERT INTO parties(id,kind,name,email,created_at) VALUES(?,?,?,?,?)',pid,kind,name,email,now());return pid;}
function applyPartner(user,data,notify=true){
 signed(user);need(!member(user),'Tài khoản đã có hồ sơ đối tác.',409);
 const pid=id('partner_');const name=str(data.name,150),kind=choice(data.kind,['dealer','vendor','both']);
 run('INSERT INTO network_partners(id,user_id,name,kind,region,phone,address,business_reference,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',pid,user.id,name,kind,str(data.region,100),str(data.phone,40),str(data.address,500),str(data.business_reference||'',200,false),now(),now());
 if(notify)queueNotification('partner',pid,{...data,name,kind,email:user.email});audit(user.id,'network.partner.applied',pid,{kind});return {id:pid};
}
function reviewPartner(user,pid,data){
 manage(user);const p=one('SELECT * FROM network_partners WHERE id=?',pid);version(p,data.version);
 const status=choice(data.status,['active','suspended','rejected']),tier=choice(data.tier||p.tier,['retail','trade','private']),commission=integer(data.commission_bps??p.commission_bps,0,5000),note=str(data.review_note,1000);
 const supplier=p.supplier_party_id||(['vendor','both'].includes(p.kind)&&status==='active'?party('supplier',p.name):null);
 const customer=p.customer_party_id||(['dealer','both'].includes(p.kind)&&status==='active'?party('customer',p.name):null);
 run('UPDATE network_partners SET status=?,tier=?,commission_bps=?,supplier_party_id=?,customer_party_id=?,review_note=?,version=version+1,updated_at=? WHERE id=?',status,tier,commission,supplier,customer,note,now(),pid);
 audit(user.id,'network.partner.reviewed',pid,{status,tier,commission_bps:commission,note});return {id:pid};
}
function offerInput(data){
 const retail=integer(data.retail_price,1,100000000000),trade=integer(data.trade_price,1,retail),privatePrice=integer(data.private_price,1,trade);
 return {title:str(data.title,180),category:choice(data.category,categories),material:str(data.material,120),description:str(data.description||'',2000,false),origin_type:choice(data.origin_type||'unknown',['natural','lab','recycled','unknown','not_applicable']),report_lab:str(data.report_lab||'',80,false),report_number:str(data.report_number||'',100,false),weight_mg:integer(data.weight_mg||0,0,1000000000),carat_milli:integer(data.carat_milli||0,0,10000000),purity:integer(data.purity||0,0,10000),provenance:str(data.provenance||'',1000,false),retail_price:retail,trade_price:trade,private_price:privatePrice,min_quantity:integer(data.min_quantity||1,1,100),stock:integer(data.stock??0,0,100000),lead_days:integer(data.lead_days??2,0,365)};
}
function saveOffer(user,oid,data){
 signed(user);const admin=staff(user);let vendor;if(admin)manage(user);else vendor=partnerVendor(user);
 const existing=oid?one('SELECT * FROM network_offers WHERE id=?',oid):null;
 if(oid){version(existing,data.version);need(admin||existing.vendor_id===vendor.id,'Không có quyền sửa chào bán này.',403);}
 const fields=offerInput(data);if(existing)need(fields.stock>=existing.reserved||!existing.vendor_id,'Số lượng không được thấp hơn lượng đã giữ.');
 const vendorId=existing?existing.vendor_id:(vendor?.id||data.vendor_id||null);
 if(vendorId){const v=one('SELECT * FROM network_partners WHERE id=?',vendorId);need(v&&v.status==='active'&&['vendor','both'].includes(v.kind),'Nhà cung ứng chưa hoạt động.');}
 let productId=existing?.product_id||null,locationId=existing?.location_id||null,image=existing?.image||'';
 if(!vendorId){productId=str(data.product_id||productId,80);locationId=str(data.location_id||locationId,80);const product=one("SELECT * FROM products WHERE id=? AND status='active'",productId);need(product&&one('SELECT id FROM locations WHERE id=? AND active=1',locationId),'Mẫu hàng hoặc kho không hợp lệ.');image=product.image;}
 const status=admin?choice(data.status||'pending',['pending','active','paused','rejected']):'pending';
 const note=admin?str(data.review_note||'',1000,false):'';
 if(existing){const names=Object.keys(fields);run(`UPDATE network_offers SET ${names.map(k=>k+'=?').join(',')},status=?,review_note=?,version=version+1,updated_at=? WHERE id=?`,...Object.values(fields),status,note,now(),oid);}
 else {oid=id('offer_');const record={id:oid,vendor_id:vendorId,product_id:productId,location_id:locationId,...fields,image,status,review_note:note,created_at:now(),updated_at:now()};run(`INSERT INTO network_offers(${Object.keys(record).join(',')}) VALUES(${Object.keys(record).map(()=>'?').join(',')})`,...Object.values(record));}
 audit(user.id,'network.offer.saved',oid,{status,vendor:vendorId});return {id:oid};
}
function reviewOffer(user,oid,data){manage(user);const o=one('SELECT * FROM network_offers WHERE id=?',oid);version(o,data.version);const status=choice(data.status,['active','paused','rejected']),note=str(data.review_note,1000);if(o.vendor_id)need(one('SELECT status FROM network_partners WHERE id=?',o.vendor_id)?.status==='active','Cần duyệt nhà cung ứng trước.');run('UPDATE network_offers SET status=?,review_note=?,version=version+1,updated_at=? WHERE id=?',status,note,now(),oid);audit(user.id,'network.offer.reviewed',oid,{status,note});return {id:oid};}
function createOrder(user,data,notify=true){
 signed(user);need(Array.isArray(data.lines)&&data.lines.length>0&&data.lines.length<=30,'Chọn từ 1 đến 30 chào bán.');
 const tier=tierFor(user),partner=member(user),offers=offerRows(),seen=new Set(),chosen=[];
 for(const line of data.lines){const o=offers.find(o=>o.id===line.offer_id);need(o&&activeOffer(o),'Chào bán không còn được giao dịch.',409);version(o,line.version);need(o.vendor_id!==partner?.id,'Không thể đặt mua chào bán của chính mình.');need(!seen.has(o.id),'Chào bán bị lặp.');seen.add(o.id);const qty=integer(line.quantity,o.min_quantity,100);need(qty<=available(o),'Số lượng vượt hàng đang khả dụng.',409);const unit=price(o,tier);need(line.unit_price===unit,'Bảng giá đã thay đổi. Tải lại danh mục trước khi gửi.',409);chosen.push({o,qty,unit,total:integer(unit*qty,1)});}
 const total=amountTotal(chosen.map(l=>l.total)),oid=id('net_order_'),at=now(),address=str(data.address,700),note=str(data.note||'',2000,false);
 const partyId=partner?.customer_party_id||party('customer',user.name,user.email);
 run('INSERT INTO network_orders(id,code,buyer_id,partner_id,party_id,tier,total,address,note,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',oid,reference('NX'),user.id,partner?.status==='active'?partner.id:null,partyId,tier,total,address,note,new Date(Date.now()+24*3600000).toISOString(),at,at);
 const keys=[...new Set(chosen.map(l=>l.o.vendor_id||'maison:'+l.o.location_id))];
 for(const key of keys){const lines=chosen.filter(l=>(l.o.vendor_id||'maison:'+l.o.location_id)===key),o=lines[0].o,gid=id('net_group_'),vendor=o.vendor_id?one('SELECT * FROM network_partners WHERE id=?',o.vendor_id):null,bps=vendor?.commission_bps||0,groupTotal=amountTotal(lines.map(l=>l.total)),commission=amountTotal(lines.map(l=>rate(l.total,bps)));
  run('INSERT INTO network_groups(id,order_id,vendor_id,location_id,seller_name,total,commission,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',gid,oid,o.vendor_id,o.location_id,o.seller_name||'Phước Swiss · '+o.location_name,groupTotal,commission,at,at);
  for(const l of lines)run('INSERT INTO network_order_lines VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id('net_line_'),gid,l.o.id,l.o.title,l.o.category,l.o.image,l.qty,l.unit,l.total,l.o.version,bps,JSON.stringify(passport(l.o)));
 }
 if(notify)queueNotification('distribution',oid,{code:one('SELECT code FROM network_orders WHERE id=?',oid).code,name:user.name,email:user.email,address,note,items:chosen.map(l=>l.o.title+' × '+l.qty).join(', ')});audit(user.id,'network.order.requested',oid,{total,tier,groups:keys.length});return buyerOrderView(one('SELECT * FROM network_orders WHERE id=?',oid));
}
function reserveOrder(user,oid,data){
 manage(user);const order=one('SELECT * FROM network_orders WHERE id=?',oid);version(order,data.version);need(order.status==='requested','Yêu cầu đã được xử lý.');need(order.expires_at>now(),'Báo giá đã hết hạn; khách cần tạo yêu cầu mới.',409);
 if(order.partner_id)need(one('SELECT status FROM network_partners WHERE id=?',order.partner_id)?.status==='active','Đối tác đặt hàng đang bị tạm ngưng.',409);
 const groups=all('SELECT * FROM network_groups WHERE order_id=?',oid),offers=offerRows();
 for(const g of groups){const lines=all('SELECT * FROM network_order_lines WHERE group_id=?',g.id),serialLines=[],used=new Set();
  for(const l of lines){const o=offers.find(o=>o.id===l.offer_id);need(o&&activeOffer(o),'Có chào bán không còn hoạt động.',409);need(o.version===l.offer_version,'Chào bán đã thay đổi. Cần yêu cầu báo giá mới.',409);need(available(o)>=l.quantity,'Không đủ hàng khả dụng để giữ chỗ.',409);
   if(o.vendor_id){const result=run('UPDATE network_offers SET reserved=reserved+? WHERE id=? AND stock-reserved>=?',l.quantity,o.id,l.quantity);need(result.changes===1,'Không đủ tồn đối tác.',409);}
   else {const items=all("SELECT id FROM items WHERE product_id=? AND location_id=? AND status='in_stock' AND ownership='company' AND mounted_in IS NULL ORDER BY received_at,id",o.product_id,o.location_id).filter(i=>!used.has(i.id)).slice(0,l.quantity);need(items.length===l.quantity,'Có serial vừa được giữ cho giao dịch khác.',409);for(const item of items){used.add(item.id);serialLines.push({item_id:item.id,unit_price:l.unit_price,tax_bps:0});}}
  }
  let doc=null;if(!g.vendor_id){doc=domain.createDocument(user,{kind:'sale',location_id:g.location_id,party_id:order.party_id,note:'The Exchange · '+order.code,lines:serialLines});doc=domain.approveDocument(user,doc.id,{version:doc.version});need(doc.total===g.total,'Tổng chứng từ không khớp.',500);}
  run("UPDATE network_groups SET status='reserved',document_id=?,version=version+1,updated_at=? WHERE id=?",doc?.id||null,now(),g.id);
 }
 run("UPDATE network_orders SET status='reserved',version=version+1,updated_at=? WHERE id=?",now(),oid);audit(user.id,'network.order.reserved',oid);return {id:oid};
}
function cancelOrder(user,oid,data){
 signed(user);const o=one('SELECT * FROM network_orders WHERE id=?',oid);version(o,data.version);need(staff(user)||o.buyer_id===user.id,'Không có quyền hủy yêu cầu này.',403);
 need(o.status==='requested'||(staff(user)&&o.status==='reserved'),'Chỉ hủy trước khi phát sinh giao nhận. Khách chỉ tự hủy yêu cầu chưa duyệt.');
 const groups=all('SELECT * FROM network_groups WHERE order_id=?',oid);need(groups.every(g=>g.paid===0&&['requested','reserved'].includes(g.status)),'Đơn đã có tiền hoặc giao nhận; cần đối soát riêng.');
 if(o.status==='reserved'){manage(user);for(const g of groups){if(g.document_id){const d=one('SELECT * FROM documents WHERE id=?',g.document_id);domain.cancelDocument(user,d.id,{version:d.version,reason:'Hủy '+o.code});}else for(const l of all('SELECT * FROM network_order_lines WHERE group_id=?',g.id))run('UPDATE network_offers SET reserved=reserved-? WHERE id=?',l.quantity,l.offer_id);}}
 run("UPDATE network_groups SET status='cancelled',version=version+1,updated_at=? WHERE order_id=?",now(),oid);run("UPDATE network_orders SET status='cancelled',version=version+1,updated_at=? WHERE id=?",now(),oid);audit(user.id,'network.order.cancelled',oid,{reason:str(data.reason||'Hủy yêu cầu',500)});return {id:oid};
}
function receiveMoney(user,gid,data){
 finance(user);const g=one('SELECT * FROM network_groups WHERE id=?',gid);version(g,data.version);need(['reserved','packed'].includes(g.status),'Chỉ ghi nhận thu khi kiện hàng đã được xác nhận.');
 const amount=integer(data.amount,1,g.total-g.paid),ref=str(data.reference,100),method=choice(data.method,['cash','bank']);need(!one('SELECT id FROM network_money WHERE reference=?',ref),'Tham chiếu đã tồn tại.',409);
 need(!one('SELECT id FROM payments WHERE reference=?',ref),'Tham chiếu đã được dùng trong sổ thu chi Maison.',409);
 const mid=id('net_money_'),order=one('SELECT * FROM network_orders WHERE id=?',g.order_id);
 if(g.document_id){const d=one('SELECT * FROM documents WHERE id=?',g.document_id);domain.addPayment(user,d.id,{version:d.version,amount,method,reference:ref,note:'Thu '+order.code});}
 else journal(null,'network.receipt:'+mid,'Tiền chờ giao đối tác · '+order.code,[{account:method==='cash'?'111':'112',debit:amount},{account:'NET_CLEARING',credit:amount,party:order.party_id}]);
 run('INSERT INTO network_money VALUES(?,?,?,?,?,?,?,?)',mid,gid,'receipt',amount,ref,method,user.id,now());run('UPDATE network_groups SET paid=paid+?,version=version+1,updated_at=? WHERE id=?',amount,now(),gid);audit(user.id,'network.receipt.recorded',gid,{amount,reference:ref});return {id:gid};
}
function fulfill(user,gid,data){
 signed(user);const g=one('SELECT * FROM network_groups WHERE id=?',gid);version(g,data.version);
 if(staff(user))manage(user);else need(partnerVendor(user).id===g.vendor_id,'Không có quyền giao kiện hàng này.',403);
 const action=choice(data.action,['pack','ship','deliver']),next={pack:'packed',ship:'shipped',deliver:'delivered'}[action],before={pack:'reserved',ship:'packed',deliver:'shipped'}[action];need(g.status===before,'Thứ tự giao nhận chưa hợp lệ.');need(!g.dispute,'Kiện hàng đang được đối soát khiếu nại.');
 let tracking=g.tracking,delivery=g.delivery_reference;
 if(action==='ship'){
  need(g.paid===g.total,'Cần ghi nhận đủ tiền trước khi bàn giao vận chuyển.');tracking=str(data.reference,200);
  if(g.document_id){const d=one('SELECT * FROM documents WHERE id=?',g.document_id);domain.postDocument(user,d.id,{version:d.version});}
  else for(const l of all('SELECT * FROM network_order_lines WHERE group_id=?',g.id)){const changed=run('UPDATE network_offers SET stock=stock-?,reserved=reserved-? WHERE id=? AND reserved>=? AND stock>=?',l.quantity,l.quantity,l.offer_id,l.quantity,l.quantity);need(changed.changes===1,'Tồn đối tác không khớp.',409);}
 }
 if(action==='deliver'){
  delivery=str(data.reference,500);
  if(g.vendor_id){const vendor=one('SELECT * FROM network_partners WHERE id=?',g.vendor_id),order=one('SELECT * FROM network_orders WHERE id=?',g.order_id);journal(null,'network.delivery:'+g.id,'Giao hàng đối tác · '+order.code,[{account:'NET_CLEARING',debit:g.total,party:order.party_id},{account:'NET_VENDOR_PAYABLE',credit:g.total-g.commission,party:vendor.supplier_party_id},{account:'NET_COMMISSION',credit:g.commission,party:vendor.supplier_party_id}]);}
 }
 run('UPDATE network_groups SET status=?,tracking=?,delivery_reference=?,version=version+1,updated_at=? WHERE id=?',next,tracking,delivery,now(),gid);
 const done=one("SELECT count(*) n FROM network_groups WHERE order_id=? AND status!='delivered'",g.order_id).n===0;
 run('UPDATE network_orders SET status=?,version=version+1,updated_at=? WHERE id=?',done?'completed':'processing',now(),g.order_id);audit(user.id,'network.fulfillment.'+action,gid,{reference:data.reference||''});return {id:gid};
}
function payout(user,gid,data){
 finance(user);const g=one('SELECT * FROM network_groups WHERE id=?',gid);version(g,data.version);need(g.vendor_id&&g.status==='delivered'&&!g.dispute,'Chỉ đối soát hàng đã giao, không có khiếu nại.');const amount=integer(data.amount,1,g.total-g.commission-g.payout),ref=str(data.reference,100),method=choice(data.method,['cash','bank']);need(!one('SELECT id FROM network_money WHERE reference=?',ref),'Tham chiếu đã tồn tại.',409);
 need(!one('SELECT id FROM payments WHERE reference=?',ref),'Tham chiếu đã được dùng trong sổ thu chi Maison.',409);
 const mid=id('net_money_'),vendor=one('SELECT * FROM network_partners WHERE id=?',g.vendor_id);journal(null,'network.payout:'+mid,'Đối soát nhà cung ứng · '+g.seller_name,[{account:'NET_VENDOR_PAYABLE',debit:amount,party:vendor.supplier_party_id},{account:method==='cash'?'111':'112',credit:amount}]);
 run('INSERT INTO network_money VALUES(?,?,?,?,?,?,?,?)',mid,gid,'payout',amount,ref,method,user.id,now());run('UPDATE network_groups SET payout=payout+?,version=version+1,updated_at=? WHERE id=?',amount,now(),gid);audit(user.id,'network.payout.recorded',gid,{amount,reference:ref});return {id:gid};
}
function dispute(user,gid,data){
 signed(user);const g=one('SELECT * FROM network_groups WHERE id=?',gid);version(g,data.version);const order=one('SELECT * FROM network_orders WHERE id=?',g.order_id);need(staff(user)||order.buyer_id===user.id,'Không có quyền với kiện hàng này.',403);need(['shipped','delivered'].includes(g.status),'Chỉ tạo hồ sơ sau khi giao vận.');const note=str(data.note,1000);
 if(data.resolve){manage(user);need(g.dispute,'Kiện hàng chưa có khiếu nại.');run("UPDATE network_groups SET dispute='',version=version+1,updated_at=? WHERE id=?",now(),gid);}else {need(!g.dispute,'Đã có hồ sơ cần xử lý.');run('UPDATE network_groups SET dispute=?,version=version+1,updated_at=? WHERE id=?',note,now(),gid);}
 audit(user.id,data.resolve?'network.dispute.resolved':'network.dispute.opened',gid,{note});return {id:gid};
}
export function networkWrite(user,p,data){
 need(mode==='demo','Luồng phân phối đang ở giai đoạn nghiệm thu demo; chưa mở giao dịch thật.',409);
 if(p==='/network/apply')return applyPartner(user,data);
 if(p==='/network/offers')return saveOffer(user,null,data);
 if(p==='/network/orders')return createOrder(user,data);
 let m=p.match(/^\/network\/partners\/([^/]+)\/review$/);if(m)return reviewPartner(user,m[1],data);
 m=p.match(/^\/network\/offers\/([^/]+)(?:\/(review))?$/);if(m)return m[2]?reviewOffer(user,m[1],data):saveOffer(user,m[1],data);
 m=p.match(/^\/network\/orders\/([^/]+)\/(reserve|cancel)$/);if(m)return (m[2]==='reserve'?reserveOrder:cancelOrder)(user,m[1],data);
 m=p.match(/^\/network\/groups\/([^/]+)\/(receipt|fulfill|payout|dispute)$/);if(m)return ({receipt:receiveMoney,fulfill,payout,dispute}[m[2]])(user,m[1],data);
 need(false,'Không tìm thấy thao tác phân phối.',404);
}

export function initializeNetwork(){
 if(mode!=='demo'||setting('network_demo_v1'))return;
 transaction(()=>{
  const owner=one("SELECT * FROM users WHERE role='owner' ORDER BY created_at LIMIT 1");if(!owner)return;
  const partnerSeeds=[['dealer','Maison An Nhiên · đại lý mẫu','dealer','trade','Đà Nẵng'],['supplier','Aurelia Gems · nhà cung ứng mẫu','vendor','retail','TP. Hồ Chí Minh'],['metals','Atelier Métal · nhà cung ứng mẫu','vendor','retail','Hà Nội']];
  for(const [key,name,kind,tier,region] of partnerSeeds){const uid='net-demo-'+key;run('INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',uid,name,key+'@phuocswiss.demo',passwordHash('phuocswiss'),'customer',now());const p=applyPartner({id:uid},{name,kind,region,phone:'000 000 0000',address:region+' · địa chỉ minh họa',business_reference:'DEMO-'+key.toUpperCase()},false);reviewPartner(owner,p.id,{version:1,status:'active',tier,commission_bps:key==='metals'?500:1200,review_note:'Hồ sơ mẫu để kiểm thử; chưa xác minh pháp nhân thực.'});}
  for(const [product,loc] of [['151','central'],['149','danang'],['148','saigon'],['104','central'],['152','saigon'],['154','danang']]){const p=one('SELECT * FROM products WHERE id=?',product);if(!p)continue;saveOffer(owner,null,{title:p.name,category:'jewelry',material:p.material||'Vàng trắng 18K',description:p.description,product_id:p.id,location_id:loc,retail_price:p.price,trade_price:Math.round(p.price*.91),private_price:Math.round(p.price*.87),stock:0,weight_mg:3200,purity:7500,lead_days:2,status:'active',provenance:'Kho định danh Phước Swiss · dữ liệu vận hành minh họa'});}
  const gem=member({id:'net-demo-supplier'}),metal=member({id:'net-demo-metals'});
  const rows=[
   [gem.id,'Kim cương Round Brilliant · 1.02 ct','diamond','Kim cương tự nhiên',1020,204,0,86000000,8,'natural','D · VS1 · Excellent · thông số minh họa'],
   [gem.id,'Sapphire Royal Blue · 2.35 ct','gemstone','Corundum · sapphire xanh',2350,470,0,42000000,5,'natural','Màu xanh hoàng gia · thông tin xử lý chưa đối chiếu'],
   [gem.id,'Pearl Collection · Akoya','pearl','Ngọc trai nuôi cấy',0,2100,0,18500000,12,'unknown','Lô tuyển chọn minh họa · đường kính 7–8 mm'],
   [metal.id,'Vàng nguyên liệu · 999.9','gold','Vàng tinh luyện',0,3750,9999,15000000,24,'not_applicable','Đơn vị 3.750 mg · giá cố định minh họa, không phải giá thị trường'],
   [metal.id,'Bạc nguyên liệu · 999','silver','Bạc tinh luyện',0,100000,9990,3200000,40,'not_applicable','Đơn vị 100 gram · giá và tồn minh họa'],
   [gem.id,'Emerald Atelier · 1.80 ct','gemstone','Beryl · emerald',1800,360,0,36500000,4,'natural','Chào bán đang chờ duyệt · thông tin nguồn khai báo']
  ];
  for(const [vendor,title,category,material,carat,weight,purity,retail,stock,origin,description] of rows)saveOffer(owner,null,{vendor_id:vendor,title,category,material,carat_milli:carat,weight_mg:weight,purity,retail_price:retail,trade_price:Math.round(retail*.93),private_price:Math.round(retail*.9),stock,origin_type:origin,description,provenance:'Thông tin mẫu do nhà cung ứng khai báo; chưa đối chiếu báo cáo hay hiện vật.',report_lab:['diamond','gemstone'].includes(category)?'Chưa đối chiếu':'',lead_days:3,status:title.startsWith('Emerald')?'pending':'active'});
  const dealer=one("SELECT * FROM users WHERE id='net-demo-dealer'"),list=offerRows().filter(activeOffer);
  const make=lines=>createOrder(dealer,{address:'Showroom đối tác mẫu · Đà Nẵng · không giao thực tế',note:'Đơn minh họa luồng phân phối, không phát sinh giao dịch thật.',lines:lines.map(([o,q])=>({offer_id:o.id,version:o.version,quantity:q,unit_price:price(o,'trade')}))},false);
  const house=list.find(o=>!o.vendor_id&&available(o)>0),diamond=list.find(o=>o.category==='diamond');
  if(house&&diamond)make([[house,1],[diamond,1]]);
  const stone=list.find(o=>o.category==='gemstone');if(stone){const o=make([[stone,1]]);reserveOrder(owner,o.id,{version:o.version});let g=one('SELECT * FROM network_groups WHERE order_id=?',o.id);receiveMoney(owner,g.id,{version:g.version,amount:Math.round(g.total/4),reference:'NET-DEMO-DEPOSIT-1',method:'bank'});g=one('SELECT * FROM network_groups WHERE id=?',g.id);fulfill(owner,g.id,{version:g.version,action:'pack'});}
  const gold=list.find(o=>o.category==='gold');if(gold){const o=make([[gold,2]]);reserveOrder(owner,o.id,{version:o.version});let g=one('SELECT * FROM network_groups WHERE order_id=?',o.id);receiveMoney(owner,g.id,{version:g.version,amount:g.total,reference:'NET-DEMO-RECEIPT-2',method:'bank'});for(const action of ['pack','ship','deliver']){g=one('SELECT * FROM network_groups WHERE id=?',g.id);fulfill(owner,g.id,{version:g.version,action,reference:action==='ship'?'DEMO-SHIP-002':'DEMO-DELIVERY-002'});}g=one('SELECT * FROM network_groups WHERE id=?',g.id);payout(owner,g.id,{version:g.version,amount:Math.floor((g.total-g.commission)/2),reference:'NET-DEMO-PAYOUT-2',method:'bank'});}
  saveSetting('network_demo_v1',true);audit(owner.id,'network.demo.initialized','network');
 });
}
