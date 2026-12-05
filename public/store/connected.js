(() => {
 const base=document.querySelector('meta[name="app-base"]')?.content||'';
 const form=document.querySelector('#appointment-form');
 if(form)form.addEventListener('submit',async event=>{
  event.preventDefault();event.stopImmediatePropagation();
  if(!form.reportValidity())return;
  const button=form.querySelector('[type=submit]'),q=id=>document.getElementById(id).value;
  let error=form.querySelector('[role=alert]');if(!error){error=document.createElement('p');error.setAttribute('role','alert');error.style.color='#a4474b';form.append(error)}error.textContent='';button.disabled=true;button.textContent='Đang lưu yêu cầu…';
  const data={kind:'appointment',name:q('appointment-name'),contact:q('appointment-contact'),location_id:({leduan:'danang',ongichkhiem:'ongichkhiem',lythaito:'saigon'})[q('appointment-store')],date:q('appointment-date'),time:q('appointment-time'),note:q('appointment-note')};
  try{const session=await fetch(base+'/api/session').then(r=>r.json());const response=await fetch(base+'/api/requests',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf,'Idempotency-Key':Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error);document.querySelector('#appointment-preview').textContent='Mã yêu cầu: '+result.code+'\n\n'+data.name+'\n'+data.contact+'\n'+data.date+' · '+data.time+'\n\n'+data.note;document.querySelector('#appointment-email').hidden=true;form.hidden=true;document.querySelector('#appointment-summary').hidden=false;}
  catch(e){error.textContent=e.message||'Chưa thể lưu. Vui lòng thử lại.'}finally{button.disabled=false;button.textContent='Gửi yêu cầu tư vấn'}
 },true);
})();

// Make intentional horizontal comparison scrolling discoverable and keyboard accessible.
(() => {
 const wrap = document.querySelector('#compare-content');
 if (!wrap) return;
 const hint = document.createElement('p');
 hint.className = 'comparison-scroll-hint';
 hint.id = 'comparison-scroll-hint';
 hint.textContent = '↔ Vuốt ngang hoặc dùng phím mũi tên để xem các thiết kế.';
 hint.hidden = true;
 wrap.before(hint);
 wrap.setAttribute('role', 'region');
 wrap.setAttribute('aria-labelledby', 'compare-title');
 wrap.setAttribute('aria-describedby', hint.id);
 const update = () => {
  const overflow = wrap.clientWidth > 0 && wrap.scrollWidth > wrap.clientWidth + 1;
  hint.hidden = !overflow;
  if (overflow) wrap.tabIndex = 0;
  else wrap.removeAttribute('tabindex');
 };
 new ResizeObserver(update).observe(wrap);
 new MutationObserver(update).observe(wrap, {childList: true, subtree: true});
})();
