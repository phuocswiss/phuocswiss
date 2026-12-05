import nodemailer from 'nodemailer';
import {resolveTxt} from 'node:dns/promises';
import {all,one,run,id,now,transaction,permit,requireValue as need,audit,mode} from './db.mjs';

export const notificationRecipient = process.env.NOTIFICATION_TO || (mode === 'demo' ? 'lexuan2201@gmail.com' : process.env.PHUOCSWISS_ADMIN_EMAIL || '');
export const conciergePhone='0899231687';
const enabled=()=>process.env.NOTIFICATIONS_ENABLED==='1';
const spfIp=process.env.NOTIFICATION_SPF_IPV4||'';
let deliveryReady=!spfIp,deliveryNote=spfIp?'Đang chờ bản ghi SPF của tên miền gửi.':'',dnsCheckedAt=0;
export function spfPermitsSender(records,ip){
 const spf=records.map(parts=>parts.join('').trim().toLowerCase()).filter(record=>record.startsWith('v=spf1 '));
 return spf.length===1&&spf[0].split(/\s+/).some(token=>token==='ip4:'+ip||token==='ip4:'+ip+'/32');
}
async function senderReady(){
 if(!spfIp)return true;
 if(Date.now()-dnsCheckedAt<60000)return deliveryReady;
 dnsCheckedAt=Date.now();
 try{
  const domain=(process.env.NOTIFICATION_FROM||'phuocswiss-preview@swgcontrol.com').split('@').pop();
  deliveryReady=spfPermitsSender(await resolveTxt(domain),spfIp);
  deliveryNote=deliveryReady?'Tên miền gửi đã có SPF cho VPS.':'Chờ một bản ghi SPF hợp lệ cho VPS. Thông báo vẫn được giữ trong hàng đợi.';
 }catch{deliveryReady=false;deliveryNote='DNS chưa công bố SPF hoặc tạm thời chưa phản hồi. Hệ thống sẽ tự kiểm tra lại.'}
 return deliveryReady;
}
const fields={code:'Mã yêu cầu',name:'Họ tên / doanh nghiệp',contact:'Liên hệ',email:'Email',phone:'Điện thoại',location:'Showroom',items:'Thiết kế',occasion:'Dịp',date:'Ngày hẹn',time:'Khung giờ',note:'Nội dung',metal:'Chất liệu',style:'Phong cách',engraving:'Khắc chữ',budget:'Ngân sách',kind:'Loại hồ sơ',region:'Khu vực',address:'Địa chỉ',business_reference:'Thông tin doanh nghiệp'};
const kinds={distribution:'Yêu cầu phân phối',appointment:'Lịch hẹn tư vấn',quote:'Yêu cầu tư vấn thiết kế',bespoke:'Thiết kế riêng',partner:'Đăng ký đối tác',registration:'Đăng ký My Maison'};
export function queueNotification(kind,subjectId,values){
 const title=kinds[kind]||'Yêu cầu khách hàng';
 const lines=Object.entries(fields).filter(([key])=>values[key]!==undefined&&values[key]!=='').map(([key,caption])=>`${caption}: ${String(values[key])}`);
 const body=['PHƯỚC SWISS · '+title,...lines,'',`Thời gian: ${now()}`,`Liên hệ Phước Swiss: ${conciergePhone}`,'Mở Maison Management để xử lý yêu cầu.','Thông báo tự động từ website preview Phước Swiss.'].join('\n');
 run('INSERT OR IGNORE INTO notification_outbox(id,event_key,kind,subject_id,recipient,subject,body,created_at) VALUES(?,?,?,?,?,?,?,?)',id('mail_'),kind+':'+subjectId,kind,subjectId,notificationRecipient,`[Phước Swiss] ${title}${values.code?' · '+values.code:''}`,body,now());
}
export function notificationOverview(user){
 permit(user,'finance');
 return {can_retry:user.role==='owner',enabled:enabled(),delivery_ready:deliveryReady,delivery_note:deliveryNote,recipient:notificationRecipient,phone:conciergePhone,rows:all('SELECT id,kind,subject_id,recipient,subject,status,attempts,last_error,created_at,accepted_at FROM notification_outbox ORDER BY created_at DESC LIMIT 100'),counts:all('SELECT status,count(*) count FROM notification_outbox GROUP BY status')};
}
export function retryNotification(user,mailId){
 permit(user,'all');const row=one('SELECT * FROM notification_outbox WHERE id=?',mailId);
 need(row&&row.status==='failed','Chỉ gửi lại thông báo đã báo lỗi.',409);
 run("UPDATE notification_outbox SET status='queued',attempts=0,next_attempt_at=0,last_error='' WHERE id=?",mailId);
 audit(user.id,'notification.retry',mailId);return {ok:true};
}
let busy=false;
// Commit the request and its outbox row together; delivery happens after commit.
export async function dispatchNotifications(transport){
 if(busy||(!transport&&!enabled()))return;
 busy=true;
 try{
  if(!transport&&!await senderReady())return;
  const sender=process.env.NOTIFICATION_FROM||'phuocswiss-preview@swgcontrol.com';
  const mailer=transport||(process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : nodemailer.createTransport({host:'127.0.0.1',port:25,secure:false,ignoreTLS:true,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000}));
  for(let i=0;i<5;i++){
   const row=transaction(()=>{
    const r=one("SELECT * FROM notification_outbox WHERE status='queued' AND next_attempt_at<=? ORDER BY created_at LIMIT 1",Date.now());
    if(r)run("UPDATE notification_outbox SET status='sending',attempts=attempts+1,next_attempt_at=? WHERE id=?",Date.now()+120000,r.id);
    return r;
   });
   if(!row)break;
   try{
    const result=await mailer.sendMail({from:{name:'Phước Swiss',address:sender},to:row.recipient,subject:row.subject,text:row.body,messageId:`<${row.id}@swgcontrol.com>`,disableFileAccess:true,disableUrlAccess:true});
    if(!result.accepted?.includes(row.recipient))throw new Error('Máy chủ thư chưa chấp nhận người nhận.');
    run("UPDATE notification_outbox SET status='accepted',accepted_at=?,transport_id=?,last_error='' WHERE id=?",now(),String(result.response||result.messageId||'').slice(0,500),row.id);
   }catch(error){
    const attempts=row.attempts+1;
    run("UPDATE notification_outbox SET status=?,next_attempt_at=?,last_error=? WHERE id=?",attempts>=5?'failed':'queued',Date.now()+Math.min(3600000,60000*2**attempts),String(error.code||'DELIVERY_ERROR')+': '+String(error.responseCode||error.message||'Không gửi được').slice(0,300),row.id);
   }
  }
 }finally{busy=false}
}
export function startNotificationWorker(){
 // In-flight messages after a restart are surfaced for manual reconciliation to avoid silent duplicates.
 run("UPDATE notification_outbox SET status='failed',last_error='Ứng dụng khởi động lại khi đang gửi. Kiểm tra nhật ký thư trước khi gửi lại.' WHERE status='sending'");
 const timer=setInterval(()=>dispatchNotifications().catch(e=>console.error('Notification worker:',e.message)),15000);timer.unref();
 return ()=>clearInterval(timer);
}
