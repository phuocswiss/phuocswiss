import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {randomUUID,randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
export const mode=process.env.APP_MODE||'demo';
export const dataDir=path.resolve(process.env.PHUOCSWISS_DATA_DIR||(process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,'PhuocSwiss','platform-review'):path.join(os.homedir(),'.local/share/phuocswiss-platform')));
mkdirSync(dataDir,{recursive:true,mode:0o700});mkdirSync(path.join(dataDir,'files'),{recursive:true,mode:0o700});
export const db=new DatabaseSync(path.join(dataDir,'phuocswiss.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('./network-schema.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('./review-schema.sql',import.meta.url),'utf8'));
let seedClock=null;
export const now=()=>seedClock||new Date().toISOString();
export const setSeedClock=value=>{seedClock=value;};
export const id=(prefix='')=>prefix+randomUUID();
export const hash=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:String(value)).digest('hex');
export const all=(sql,...args)=>db.prepare(sql).all(...args);
export const one=(sql,...args)=>db.prepare(sql).get(...args);
export const run=(sql,...args)=>db.prepare(sql).run(...args);
export function fail(message,status=400){throw Object.assign(new Error(message),{status});}
export function requireValue(condition,message,status=400){if(!condition)fail(message,status);}
export function str(value,max=300,required=true){requireValue(typeof value==='string'&&(!required||value.trim().length>0)&&value.length<=max,'Thông tin nhập chưa hợp lệ.');return value.trim();}
export function integer(value,min=0,max=1000000000000){requireValue(Number.isSafeInteger(value)&&value>=min&&value<=max,'Giá trị số nằm ngoài phạm vi cho phép.');return value;}
export function choice(value,values){requireValue(values.includes(value),'Lựa chọn không hợp lệ.');return value;}
export function passwordHash(password){const salt=randomBytes(32).toString('hex');return salt+':'+scryptSync(password,salt,64).toString('hex');}
export function verifyPassword(password,encoded){try{const[salt,h]=encoded.split(':');return timingSafeEqual(Buffer.from(h,'hex'),scryptSync(password,salt,64));}catch{return false;}}
export function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
export function audit(actor,action,subject,details={}){const previous=one('SELECT hash FROM audit ORDER BY id DESC LIMIT 1')?.hash||'0'.repeat(64),at=now(),json=JSON.stringify(details),digest=hash([previous,actor,action,subject,json,at].join('|'));run('INSERT INTO audit(actor,action,subject,details,created_at,previous_hash,hash) VALUES(?,?,?,?,?,?,?)',actor,action,subject,json,at,previous,digest);}
export function verifyAudit(){let previous='0'.repeat(64);for(const r of all('SELECT * FROM audit ORDER BY id')){if(r.previous_hash!==previous||r.hash!==hash([previous,r.actor,r.action,r.subject,r.details,r.created_at].join('|')))return false;previous=r.hash;}return true;}
export function code(prefix){const day=now().slice(2,10).replaceAll('-','');const count=one('SELECT count(*) n FROM documents WHERE code LIKE ?',`${prefix}-${day}%`).n;return `${prefix}-${day}-${String(count+1).padStart(4,'0')}`;}
export function setting(key){const row=one('SELECT value FROM settings WHERE key=?',key);return row?JSON.parse(row.value):null;}
export function saveSetting(key,value){run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(value));}
export function journal(documentId,reference,description,entries){const rows=entries.filter(r=>r.debit||r.credit);const debit=rows.reduce((s,r)=>s+(r.debit||0),0),credit=rows.reduce((s,r)=>s+(r.credit||0),0);requireValue(debit===credit&&Number.isSafeInteger(debit),'Bút toán không cân đối.',500);if(!rows.length)return;const entry=id('je_');run('INSERT INTO journal_entries VALUES(?,?,?,?,?)',entry,documentId,reference,description,now());for(const row of rows)run('INSERT INTO journal_lines(entry_id,account,debit,credit,party_id) VALUES(?,?,?,?,?)',entry,row.account,row.debit||0,row.credit||0,row.party||null);}
export const roles={owner:['all'],manager:['dashboard','catalog','inventory','purchase','sales','approve','payments','finance','people','documents','services','requests','audit'],sales:['dashboard','catalog','inventory','sales','people','documents','services','requests'],warehouse:['dashboard','catalog','inventory','receive','documents','services'],accountant:['dashboard','catalog','inventory','payments','finance','people','documents','tax','audit'],viewer:['dashboard','catalog','inventory_read','documents_read'],customer:[]};
export const can=(user,permission)=>!!user&&(user.role==='owner'||(roles[user.role]||[]).includes(permission));
export function permit(user,permission){requireValue(can(user,permission),'Bạn không có quyền thực hiện thao tác này.',403);}
export function version(row,value){requireValue(row,'Không tìm thấy dữ liệu.',404);requireValue(row.version===value,'Dữ liệu đã thay đổi. Tải lại trước khi tiếp tục.',409);}
export function locationScope(user,...ids){if(user.location_id&&!['owner','manager','accountant'].includes(user.role))requireValue(ids.filter(Boolean).includes(user.location_id),'Dữ liệu thuộc showroom khác.',403);}
export function idempotent(actor,key,body,fn){str(key,100);const fingerprint=hash(JSON.stringify(body));return transaction(()=>{const prior=one('SELECT * FROM idempotency WHERE actor=? AND key=?',actor,key);if(prior){requireValue(prior.fingerprint===fingerprint,'Mã yêu cầu đã được dùng cho nội dung khác.',409);return JSON.parse(prior.result);}const result=fn();run('INSERT INTO idempotency VALUES(?,?,?,?,?)',actor,key,fingerprint,JSON.stringify(result),now());return result;});}
