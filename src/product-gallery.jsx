import React,{useState} from 'react';
import {Images,Upload,Star,ArrowLeft,ArrowRight,Trash2,RotateCcw} from 'lucide-react';
import {api,Photo} from './core';
import './product-gallery.css';

export function ProductGalleryField({value=[],onChange,options=[]}){
 const images=Array.isArray(value)?value:[];
 const[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[library,setLibrary]=useState(options[0]||''),[undo,setUndo]=useState(null);
 const change=next=>{setUndo(null);setError('');onChange(next)};
 async function upload(event,replaceIndex){
  const input=event.target,files=Array.from(input.files||[]);if(!files.length)return;
  setError('');setUndo(null);
  if(replaceIndex===undefined&&images.length+files.length>12){setError('Tối đa 12 ảnh. Hãy chọn ít ảnh hơn hoặc gỡ bớt ảnh hiện có.');input.value='';return}
  if(files.some(file=>file.size>4*1024*1024)){setError('Mỗi ảnh tối đa 4 MB.');input.value='';return}
  let next=[...images];setBusy(true);input.setCustomValidity('Vui lòng chờ tải ảnh hoàn tất.');
  try{
   for(let i=0;i<files.length;i++){
    const file=files[i];setProgress(`Đang tải ảnh ${i+1}/${files.length}…`);
    const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Không đọc được '+file.name));reader.readAsDataURL(file)});
    await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve();image.onerror=()=>reject(new Error('Không đọc được ảnh '+file.name+'. Chọn PNG, JPEG hoặc WebP.'));image.src=encoded});
    const base64=encoded.split(',')[1];
    const result=await api('/admin/catalog/image',{base64});
    if(replaceIndex===undefined)next.push({image:result.image,alt:''});else next[replaceIndex]={...next[replaceIndex],image:result.image};
    onChange([...next]);
   }
   setProgress(`Đã tải ${files.length} ảnh. Bấm lưu để áp dụng cho sản phẩm.`);
  }catch(e){setError(e.message);setProgress('Các ảnh đã tải thành công vẫn được giữ trong bản chỉnh sửa.')}
  finally{setBusy(false);input.setCustomValidity('');input.value=''}
 }
 const move=(index,direction)=>{const next=[...images];[next[index],next[index+direction]]=[next[index+direction],next[index]];change(next)};
 return <section className="product-gallery-editor" data-uploading={busy} aria-label="Quản lý hình ảnh sản phẩm">
  <div className="gallery-heading"><div><p className="eyebrow">PRODUCT GALLERY</p><h3>Hình ảnh sản phẩm</h3></div><span>{images.length}/12 ảnh</span></div>
  <p className="gallery-help">Thêm nhiều góc chụp, chọn ảnh đại diện và sắp xếp thứ tự hiển thị. Thay đổi có hiệu lực khi bấm lưu.</p>
  <div className="gallery-toolbar"><label className={'button primary gallery-upload '+(busy||images.length>=12?'disabled':'')}><Upload size={18}/>{busy?progress:'Thêm ảnh từ thiết bị'}<input type="file" multiple aria-label="Thêm ảnh từ thiết bị" accept="image/png,image/jpeg,image/webp" disabled={busy||images.length>=12} onChange={upload}/></label><small>Chọn nhiều ảnh cùng lúc · PNG, JPEG, WebP · tối đa 4 MB/ảnh</small></div>
  <details className="gallery-library"><summary>Thêm ảnh có sẵn trong thư viện</summary><div><select aria-label="Ảnh có sẵn" value={library} disabled={busy} onChange={e=>setLibrary(e.target.value)}>{options.map(name=><option key={name} value={name}>{'Mẫu '+name.replace('ring-','PS-').replace('.png','')}</option>)}</select><button type="button" className="button" disabled={busy||images.length>=12} onClick={()=>{if(images.some(row=>row.image===library)){setError('Ảnh này đã có trong sản phẩm.');return}change([...images,{image:library,alt:''}])}}>Thêm vào sản phẩm</button></div></details>
  {error&&<p className="error" role="alert">{error}</p>}
  {progress&&<p className="gallery-message" role="status">{progress}</p>}
  {undo&&<p className="gallery-undo" role="status">Đã gỡ ảnh khỏi bản chỉnh sửa. <button type="button" disabled={busy} onClick={()=>{onChange(undo);setUndo(null)}}><RotateCcw size={14}/>Hoàn tác</button></p>}
  {!images.length?<div className="gallery-empty"><Images size={32}/><strong>Chưa có ảnh sản phẩm</strong><p>Bấm “Thêm ảnh từ thiết bị” để bắt đầu.</p></div>:<div className="gallery-image-grid">{images.map((row,index)=><article className="gallery-image-card" key={row.image}>
   <div className="gallery-image-preview"><Photo src={row.image} alt={row.alt||`Ảnh sản phẩm ${index+1}`}/><span>{index===0?'Ảnh đại diện':`Ảnh ${index+1}`}</span></div>
   <div className="gallery-image-controls"><button type="button" className={'gallery-cover '+(index===0?'selected':'')} disabled={busy||index===0} aria-label={`Đặt ảnh ${index+1} làm đại diện`} onClick={()=>change([row,...images.filter((_,i)=>i!==index)])}><Star size={15}/>{index===0?'Đang làm đại diện':'Đặt làm đại diện'}</button>
    <label className="gallery-caption">Chú thích ảnh {index+1}<input aria-label={`Chú thích ảnh ${index+1}`} placeholder="Ví dụ: Góc nghiêng của nhẫn" maxLength={180} value={row.alt} disabled={busy} onChange={e=>change(images.map((r,i)=>i===index?{...r,alt:e.target.value}:r))}/></label>
    <div className="gallery-image-actions"><label className="gallery-replace">Đổi ảnh<input type="file" aria-label={`Đổi ảnh ${index+1}`} accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>upload(e,index)}/></label><button type="button" aria-label={`Gỡ ảnh ${index+1}`} disabled={busy} onClick={()=>{setUndo(images);setError('');onChange(images.filter((_,i)=>i!==index))}}><Trash2 size={15}/>Gỡ ảnh</button><div className="gallery-order"><button type="button" aria-label={`Chuyển ảnh ${index+1} lên trước`} disabled={busy||index===0} onClick={()=>move(index,-1)}><ArrowLeft size={16}/></button><button type="button" aria-label={`Chuyển ảnh ${index+1} ra sau`} disabled={busy||index===images.length-1} onClick={()=>move(index,1)}><ArrowRight size={16}/></button></div></div>
   </div>
  </article>)}</div>}
 </section>;
}
