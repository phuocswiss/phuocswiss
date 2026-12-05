import React,{useState} from 'react';
import {api,useData,Loading,ErrorBox,date} from './core';
const states={queued:'Chờ gửi',sending:'Đang gửi',accepted:'Máy chủ thư đã nhận',failed:'Cần kiểm tra'};
export function NotificationPanel(){
 const[tick,setTick]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const{data,error:loadError}=useData('/admin/notifications',tick);
 if(loadError)return <ErrorBox text={loadError}/>;
 if(!data)return <Loading/>;
 return <div className="notification-panel"><h3>Thông báo từ website</h3><p>Người nhận: <strong>{data.recipient}</strong><br/>Hotline: <a href={'tel:'+data.phone}>0899 231 687</a></p><p className="notice">{data.enabled?(data.delivery_ready?'Email tự động đang bật.':data.delivery_note):'LOCAL: email đang chờ cấu hình gửi; yêu cầu vẫn được lưu đầy đủ.'} Trạng thái “Máy chủ thư đã nhận” xác nhận thư đã vào hệ thống gửi, chưa xác nhận người nhận đã đọc.</p><button className="text-button" onClick={()=>setTick(t=>t+1)}>Cập nhật trạng thái email</button>{error&&<ErrorBox text={error}/>}<div className="notification-list">{data.rows.length?data.rows.map(row=><details key={row.id}><summary><span>{row.subject}</span><small>{states[row.status]} · {date(row.created_at)}</small></summary><p>{row.attempts} lần gửi · {row.recipient}</p>{row.last_error&&<p role="alert">{row.last_error}</p>}{row.status==='failed'&&data.can_retry&&<button className="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await api('/admin/notifications/'+row.id+'/retry',{});setTick(t=>t+1)}catch(e){setError(e.message)}finally{setBusy(false)}}}>Gửi lại thông báo</button>}</details>):<p className="muted">Thông báo từ lịch hẹn, tư vấn, thiết kế riêng, đăng ký tài khoản và đăng ký đối tác sẽ xuất hiện tại đây.</p>}</div></div>;
}
